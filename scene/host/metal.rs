//! Translate the arithmetic subset of stitchable Metal effects to GLSL.
//! Only numeric expressions, local variables and a return value are accepted.
//! Only the input layer and explicit project textures can be sampled.
//! No includes, loops, resource declarations or user-defined entry points.
use std::cell::RefCell;
type Result<T> = std::result::Result<T, &'static str>;
thread_local! {
    static SOURCE:RefCell<Vec<u8>>=const {RefCell::new(Vec::new())};
    static RESULT:RefCell<String>=const {RefCell::new(String::new())};
}

fn vector(name: &str) -> Option<&'static str> {
    match name {
        "half" | "float" => Some("float"),
        "float2" | "half2" => Some("vec2"),
        "float3" | "half3" => Some("vec3"),
        "float4" | "half4" => Some("vec4"),
        _ => None,
    }
}
fn name(s: &str) -> bool {
    !s.is_empty()
        && !s.as_bytes()[0].is_ascii_digit()
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn tokens(source: &str) -> Result<Vec<&str>> {
    let mut stream = source.trim_start();
    let mut tokens = Vec::new();
    while let Some(&byte) = stream.as_bytes().first() {
        if tokens.len() > 1024 {
            return Err("Too many Metal tokens");
        }
        let length = if byte.is_ascii_alphabetic() || byte == b'_' {
            stream
                .bytes()
                .take_while(|b| b.is_ascii_alphanumeric() || *b == b'_')
                .count()
        } else if byte.is_ascii_digit()
            || (byte == b'.' && stream.as_bytes().get(1).is_some_and(u8::is_ascii_digit))
        {
            stream
                .bytes()
                .take_while(|b| b.is_ascii_digit() || matches!(b, b'.' | b'f' | b'h'))
                .count()
        } else if b"()=+-*/.,?:<>^&".contains(&byte) {
            1
        } else {
            return Err("Unsupported Metal operator");
        };
        tokens.push(&stream[..length]);
        stream = stream[length..].trim_start();
    }
    Ok(tokens)
}

fn number(s: &str) -> Result<String> {
    let literal = s.trim_end_matches(['h', 'f']);
    let value = literal.parse::<f32>().map_err(|_| "Expected a number")?;
    if !value.is_finite() {
        return Err("Non-finite number");
    }
    Ok(if literal.contains('.') {
        literal.into()
    } else {
        format!("{literal}.0")
    })
}

fn translate(source: &str) -> Result<String> {
    let mut parts = source.split('\0');
    let entry = parts.next().ok_or("Missing color effect")?;
    let mut helpers = Vec::new();
    let mut code = String::new();
    for definition in parts {
        let (ret, rest) = definition.split_once(' ').ok_or("Invalid helper")?;
        let ret = vector(ret).ok_or("Invalid helper result")?;
        let (id, body) = rest.split_once(' ').ok_or("Missing helper arguments")?;
        if !name(id) || helpers.contains(&id) || helpers.len() >= 16 {
            return Err("Invalid helper name");
        }
        // The helper call graph is one level deep. Rename all source
        // identifiers before they can reach the graphics driver.
        code += &function(body, ret, &format!("h{}", helpers.len()), &[])?.1;
        helpers.push(id);
    }
    let (signature, effect) = if let Some(distortion) = entry.strip_prefix("@distortion ") {
        function(distortion, "vec2", "effect", &helpers)?
    } else {
        function(entry, "vec4", "effect", &helpers)?
    };
    Ok(format!("{signature}\n{code}{effect}"))
}

fn component(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 4
        && (s.bytes().all(|b| b"xyzw".contains(&b)) || s.bytes().all(|b| b"rgba".contains(&b)))
}

fn function(source: &str, ret: &str, id: &str, helpers: &[&str]) -> Result<(String, String)> {
    let (args, body) = source.split_once('\n').ok_or("Missing function body")?;
    let entry = id == "effect";
    let mut vars = Vec::new();
    let mut code = format!("{ret} {id}(");
    let mut signature = String::new();
    let distortion = entry && ret == "vec2";
    let mut layer = None;
    let mut textures = Vec::new();
    let mut sampler = None;
    if distortion {
        signature.push('D')
    }
    for (i, arg) in args.split(',').enumerate() {
        let mut words = arg.split_ascii_whitespace();
        let raw = words.next().ok_or("Empty argument")?;
        let id = words.next().ok_or("Missing argument name")?;
        if !name(id) || words.next().is_some() || vars.contains(&id) {
            return Err("Invalid argument name");
        }
        if entry && !distortion && i == 1 && raw == "SwiftUI::Layer" {
            signature.push('L');
            layer = Some(id);
            vars.push(id);
            continue;
        }
        let ty = match raw {
            "texture2d<half>" | "texture2d<float>" if entry && i >= 2 && textures.len() < 4 => {
                textures.push((id, i));
                "sampler2D"
            }
            _ => vector(raw).ok_or("Invalid uniform type")?,
        };
        if entry && (i == 0 && ty != "vec2" || !distortion && i == 1 && ty != "vec4") {
            return Err("Expected position and color");
        }
        if i >= 18 {
            return Err("Too many shader arguments");
        }
        if i > 0 {
            code += ", ";
        }
        code += &format!("{ty} m{i}");
        if ty == "sampler2D" {
            signature.push('T');
        } else if entry && (i >= 2 || distortion && i == 1) {
            signature.push(
                ty.chars()
                    .last()
                    .filter(|c| c.is_ascii_digit())
                    .unwrap_or('1'),
            );
        }
        vars.push(id);
    }
    if entry && !distortion && vars.len() < 2 {
        return Err("Expected a position and an input color");
    }
    code += "){\n";
    let mut finished = false;
    for statement in body.split(';').map(str::trim).filter(|s| !s.is_empty()) {
        if finished {
            return Err("Code after return");
        }
        if let Some(declaration) = statement.strip_prefix("constexpr sampler ") {
            let (key, options) = declaration.split_once('(').ok_or("Invalid sampler")?;
            let options = options.split_ascii_whitespace().collect::<String>();
            if textures.is_empty()
                || sampler.is_some()
                || !name(key.trim())
                || options != "address::repeat,filter::linear)"
            {
                return Err("Unsupported texture sampler");
            }
            sampler = Some(key.trim());
            continue;
        }
        let values = tokens(statement)?;
        let mut expr = values.as_slice();
        let mut boolean = false;
        if expr.first() == Some(&"const") {
            expr = &expr[1..];
        }
        if let ["return", tail @ ..] = expr {
            finished = true;
            expr = tail;
            code += "return ";
        } else if matches!(expr,[ty, _, "=", ..] if vector(ty).is_some() || matches!(*ty,"uint2"|"bool"))
        {
            let ty = match expr[0] {
                "uint2" => "uvec2",
                "bool" => {
                    boolean = true;
                    "bool"
                }
                _ => vector(expr[0]).ok_or("Expected local numeric variable")?,
            };
            let id = expr[1];
            if !name(id) || vars.contains(&id) {
                return Err("Invalid local name");
            }
            code += &format!("{ty} m{} = ", vars.len());
            vars.push(id);
            expr = &expr[3..];
        } else if let [id, rest @ ..] = expr {
            let index = vars
                .iter()
                .position(|v| v == id)
                .ok_or("Unbound assignment")?;
            code += &format!("m{index}");
            expr = rest;
            if let [".", field, tail @ ..] = expr {
                if !component(field) {
                    return Err("Invalid component");
                }
                code += ".";
                code += field;
                expr = tail;
            }
            expr = match expr {
                ["=", tail @ ..] => {
                    code += " = ";
                    tail
                }
                [op @ ("+" | "-" | "*" | "/"), "=", tail @ ..] => {
                    code += &format!(" {op}= ");
                    tail
                }
                _ => return Err("Expected numeric assignment"),
            };
        } else {
            return Err("Empty statement");
        }
        let mut depth = 0;
        let mut field = false;
        if expr.is_empty() {
            return Err("Empty expression");
        }
        if boolean {
            code += "bool(";
        }
        let mut skip = 0;
        for (at, &token) in expr.iter().enumerate() {
            if skip > 0 {
                skip -= 1;
                continue;
            }
            if field {
                if !component(token) {
                    return Err("Invalid component");
                }
                code += token;
                field = false;
                continue;
            }
            if matches!(expr.get(at + 1..at + 4), Some([".", "sample", "("])) {
                if layer == Some(token) {
                    code += "sampleLayer(";
                    skip = 3;
                } else if let Some((_, i)) = textures.iter().find(|(id, _)| *id == token) {
                    if sampler.is_none()
                        || expr.get(at + 4).copied() != sampler
                        || expr.get(at + 5) != Some(&",")
                    {
                        return Err("Expected a repeat sampler and texture coordinates");
                    }
                    code += &format!("texture(m{i},");
                    skip = 5;
                } else {
                    return Err("Unexpected texture sample");
                }
                depth += 1;
                if depth > 32 {
                    return Err("Expression too deep");
                }
                continue;
            }
            if at > 0 && matches!(expr[at - 1], "&" | "^") && token.as_bytes()[0].is_ascii_digit() {
                code += &format!("uint({})", number(token)?);
                continue;
            }
            // A vector called 'distance' (including distance.x) shadows
            // the builtin. Preserve the builtin for calls only.
            if expr.get(at + 1) != Some(&"(") {
                if let Some(i) = vars.iter().position(|&v| v == token) {
                    code += &format!("m{i}");
                    continue;
                }
            }
            match token {
                "(" => {
                    depth += 1;
                    if depth > 32 {
                        return Err("Expression too deep");
                    }
                    code += "("
                }
                ")" => {
                    if depth == 0 {
                        return Err("Unbalanced parentheses");
                    }
                    depth -= 1;
                    code += ")"
                }
                "." => {
                    field = true;
                    code += "."
                }
                "+" | "-" | "*" | "/" | "," | "?" | ":" | ">" | "<" | "^" | "&" => {
                    code += token;
                    code += " "
                }
                "sin" | "cos" | "tan" | "asin" | "acos" | "atan" | "sqrt" | "abs" | "pow"
                | "exp" | "exp2" | "log" | "log2" | "length" | "distance" | "normalize" | "dot"
                | "cross" | "min" | "max" | "mix" | "clamp" | "smoothstep" | "step" | "floor"
                | "ceil" | "fract" | "round" | "reflect" => code += token,
                "fabs" => code += "abs",
                "atan2" => code += "atan",
                "uint2" => code += "uvec2",
                "fmod" => code += "mod",
                "M_PI_F" => code += "3.14159265",
                _ => {
                    if let Some(ty) = vector(token) {
                        code += ty
                    } else if let Some(i) = helpers.iter().position(|&v| v == token) {
                        code += &format!("h{i}")
                    } else {
                        code += &number(token)?;
                    }
                }
            }
        }
        if depth != 0 || field {
            return Err("Incomplete expression");
        }
        if boolean {
            code += ")";
        }
        code += ";\n";
    }
    if !finished {
        return Err("Missing return value");
    }
    Ok((signature, format!("{code}}}\n")))
}
#[no_mangle]
pub extern "C" fn metal_source(len: usize) -> *mut u8 {
    if len > 16 * 1024 {
        return std::ptr::null_mut();
    }
    SOURCE.with_borrow_mut(|buf| {
        buf.resize(len, 0);
        buf.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn metal_translate() -> i32 {
    SOURCE.with_borrow(|buf| {
        RESULT.with_borrow_mut(|out| {
            let result = std::str::from_utf8(buf)
                .map_err(|_| "Expected UTF-8")
                .and_then(translate);
            match result {
                Ok(code) => {
                    *out = code;
                    out.len() as i32
                }
                Err(e) => {
                    *out = e.to_string();
                    -(out.len() as i32)
                }
            }
        })
    })
}
#[no_mangle]
pub extern "C" fn metal_result() -> *const u8 {
    RESULT.with_borrow(|s| s.as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn translate_parameterized_effect() {
        let glsl=translate("float2 p,half4 c,float t, float2 center\nfloat a = sin(p.x * .05 + t);return half4(c.rgb * half(a),c.a);").unwrap();
        assert!(glsl.starts_with("12\nvec4 effect(vec2 m0, vec4 m1, float m2, vec2 m3)"));
        assert!(glsl.contains("float m4 = sin(m0.x* .05+ m2)"));
    }
    #[test]
    fn translate_vector_updates_and_numeric_helpers() {
        let effect="float2 pos,half4 c,float4 bounds\nfloat2 uv=pos/bounds.zw; uv.y=1-uv.y; uv*=4; c.a*=noise(uv); return c;\0float noise float2 p\nreturn fract(sin(dot(p,float2(10,20))));";
        let result = translate(effect).unwrap();
        assert!(result.starts_with("4\nfloat h0(vec2 m0)"));
        assert!(result.contains("m1.a *= h0(m3)"));
        assert!(
            translate("float2 p, half4 c\nreturn f(c);\0half4 f half4 c\nreturn f(c);").is_err()
        );
        assert!(translate("float2 p, half4 c\nmain=1;return c;").is_err());
    }
    #[test]
    fn translate_layer_distortion_and_texture_arguments() {
        let wave = translate("@distortion float2 p, float2 distance\nreturn p + float2(distance.x, distance(p,distance));").unwrap();
        assert!(wave.starts_with("D2\nvec2 effect(vec2 m0, vec2 m1)"));
        assert!(wave.contains("m1.x"));
        assert!(wave.contains("distance(m0, m1)"));
        let layer = translate("float2 p, SwiftUI::Layer image, texture2d<half> tile, float f\nconstexpr sampler repeatSampler(address::repeat, filter::linear); return mix(image.sample(p), tile.sample(repeatSampler,p), f);").unwrap();
        assert!(layer.starts_with("LT1\nvec4 effect(vec2 m0, sampler2D m2, float m3)"));
        assert!(layer.contains("sampleLayer(m0)"));
        assert!(layer.contains("texture(m2,m0)"));
        for bad in [
            "float2 p, half4 c\nreturn c.sample(p);",
            "float2 p, SwiftUI::Layer l, texture2d<half> t\nreturn t.sample(s,p);",
            "float2 p, half4 c, texture2d<half> t\nconstexpr sampler s(address::repeat);return c;",
            "float2 p, half4 c\nreturn c(p);",
        ] {
            assert!(translate(bad).is_err(), "{bad}");
        }
    }
    #[test]
    fn reject_unknown_identifiers_and_control_flow() {
        for body in [
            "while(true){}",
            "return main();",
            "return imageLoad(target);",
            "return c.xyzab;",
            "return c;return c;",
            "return c.x #define evil;",
        ] {
            assert!(translate(&format!("float2 p,half4 c\n{body}")).is_err());
        }
    }
}
