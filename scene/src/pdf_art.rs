//! Static, single-page vector artwork embedded in an Xcode image set.
//! Emit a closed SVG vocabulary only. Object names, XML, links, actions,
//! metadata, bytes from strings and PDF script content never reach markup.
//! See ISO 32000-1:2008 sections 7.10, 8.4–8.10 and 11.
use super::{limited, number, numbers, open, Dict, Reader, Tokens};
use std::fmt::Write;

const MAX_SVG: usize = 4 << 20;
const MAX_PATH: usize = 1 << 20;
const MAX_OPS: usize = 120_000;
const MAX_LAYERS: usize = 64;
const MAX_FORMS: usize = 256;
const MAX_STATES: usize = 32;

fn color(values: &[f64]) -> Option<u32> {
    let channel = |v: f64| (v.clamp(0., 1.) * 255.).round() as u32;
    Some(match values {
        [g] => channel(*g) * 0x010101,
        [r, g, b] => channel(*r) << 16 | channel(*g) << 8 | channel(*b),
        [c, m, y, k] => return color(&[1. - (c + k), 1. - (m + k), 1. - (y + k)]),
        _ => return None,
    })
}
trait Fields<'a> {
    fn field(&self, name: &[u8]) -> Option<&'a [u8]>;
    fn id(&self, name: &[u8]) -> Option<usize> {
        Tokens(self.field(name)?).reference()
    }
    fn num(&self, name: &[u8]) -> Option<f64> {
        number(self.field(name)?)
    }
}
impl<'a> Fields<'a> for Dict<'a> {
    fn field(&self, name: &[u8]) -> Option<&'a [u8]> {
        self.get(name).copied()
    }
}

#[derive(Clone, Copy)]
struct Paint {
    fill: u32,
    stroke: u32,
    alpha: f64,
    line_alpha: f64,
    width: f64,
    cap: &'static str,
    join: &'static str,
    blend: &'static str,
}
impl Paint {
    const INITIAL: Self = Self {
        fill: 0,
        stroke: 0,
        alpha: 1.,
        line_alpha: 1.,
        width: 1.,
        cap: "butt",
        join: "miter",
        blend: "",
    };
    fn blend(self, out: &mut String) {
        if !self.blend.is_empty() {
            let _ = write!(out, " style=\"mix-blend-mode:{}\"", self.blend);
        }
    }
}
#[derive(Default)]
struct Path {
    data: String,
    clip: Option<bool>,
    point: [f64; 2],
}
impl Path {
    fn draw(&mut self, op: &[u8], n: &[f64]) -> Option<()> {
        match (op, n) {
            (b"m" | b"l", [x, y]) => {
                let cmd = if op == b"m" { 'M' } else { 'L' };
                write!(self.data, "{cmd}{x} {y}").ok()?;
                self.point = [*x, *y];
            }
            (b"c", [a, b, c, d, x, y]) => {
                write!(self.data, "C{a} {b} {c} {d} {x} {y}").ok()?;
                self.point = [*x, *y]
            }
            (b"v", [c, d, x, y]) => {
                return self.draw(b"c", &[self.point[0], self.point[1], *c, *d, *x, *y])
            }
            (b"y", [a, b, x, y]) => return self.draw(b"c", &[*a, *b, *x, *y, *x, *y]),
            (b"re", [x, y, w, h]) => {
                write!(self.data, "M{x} {y}h{w}v{h}H{x}Z").ok()?;
                self.point = [*x, *y]
            }
            (b"h", []) => self.data.push('Z'),
            (b"W" | b"W*", []) => self.clip = Some(op == b"W*"),
            _ => return None,
        }
        (self.data.len() <= MAX_PATH).then_some(())
    }
}
struct Vector<'a> {
    reader: Reader<'a>,
    svg: String,
    layers: usize,
    forms: usize,
    ops: usize,
    ids: usize,
}
pub(super) fn vector(input: &[u8]) -> Option<Vec<u8>> {
    let (reader, mut id) = open(input)?;
    let mut v = Vector {
        reader,
        svg: String::new(),
        layers: 0,
        forms: 0,
        ops: 0,
        ids: 0,
    };
    let mut bbox = None;
    let mut resources = None;
    for _ in 0..16 {
        let (dict, _) = v.reader.object(id)?;
        if let Some(media) = dict.field(b"/MediaBox") {
            bbox = Some(numbers::<4>(media)?)
        }
        if let Some(res) = dict.field(b"/Resources") {
            resources = Some(v.dict(res)?)
        }
        if dict.num(b"/Rotate").unwrap_or(0.) != 0. {
            return None;
        }
        match dict.field(b"/Type")? {
            b"/Pages" => {
                let mut kids = Tokens(dict.field(b"/Kids")?);
                kids.expect(b"[")?;
                id = kids.reference()?;
                kids.expect(b"]")?;
            }
            b"/Page" => {
                let [x, y, r, t] = bbox?;
                let (w, h) = (r - x, t - y);
                if !(0.01..=16384.).contains(&w) || !(0.01..=16384.).contains(&h) {
                    return None;
                }
                write!(v.svg,"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\"><g transform=\"matrix(1 0 0 -1 {} {t})\">",-x).ok()?;
                let resources = resources.unwrap_or_default();
                let bytes = v.contents(dict.field(b"/Contents")?)?;
                v.render(&resources, &bytes, Paint::INITIAL)?;
                v.svg.push_str("</g></svg>");
                return (v.svg.len() <= MAX_SVG).then(|| v.svg.into_bytes());
            }
            _ => return None,
        }
    }
    None
}

impl<'a> Vector<'a> {
    fn dict(&mut self, raw: &'a [u8]) -> Option<Dict<'a>> {
        if raw.starts_with(b"<<") {
            self.reader.remaining = self.reader.remaining.checked_sub(raw.len())?;
            Tokens(raw).dictionary()
        } else {
            Some(self.reader.object(Tokens(raw).reference()?)?.0)
        }
    }
    fn contents(&mut self, raw: &'a [u8]) -> Option<Vec<u8>> {
        let mut tokens = Tokens(raw);
        let array = raw.starts_with(b"[");
        if array {
            tokens.expect(b"[")?
        }
        let mut bytes = Vec::new();
        for _ in 0..64 {
            tokens.skip();
            if array && tokens.0.starts_with(b"]") {
                return Some(bytes);
            }
            let (dict, tail) = self.reader.object(tokens.reference()?)?;
            let data = self.reader.stream_bytes(&dict, tail)?;
            if !array {
                return Some(data.into_owned());
            }
            if bytes.len() + data.len() > super::MAX_STREAM {
                return None;
            }
            bytes.extend_from_slice(&data);
            bytes.push(b'\n');
        }
        None
    }
    fn serial(&mut self) -> String {
        self.ids += 1;
        format!("p{}", self.ids)
    }
    fn group(&mut self) -> Option<()> {
        self.layers += 1;
        (self.layers <= MAX_LAYERS).then_some(())
    }
    fn pop(&mut self, count: usize) {
        while self.layers > count {
            self.svg.push_str("</g>");
            self.layers -= 1
        }
    }
    fn matrix(&mut self, values: &[f64]) -> Option<()> {
        let [a, b, c, d, x, y] = values else {
            return None;
        };
        if [a, b, c, d].iter().any(|n| n.abs() > 32768.) {
            return None;
        }
        self.group()?;
        write!(
            self.svg,
            "<g transform=\"matrix({a} {b} {c} {d} {x} {y})\">"
        )
        .ok()
    }
    fn clip(&mut self, data: &str, evenodd: bool) -> Option<()> {
        let id = self.serial();
        let rule = if evenodd { "evenodd" } else { "nonzero" };
        self.group()?;
        write!(self.svg,"<clipPath id=\"{id}\"><path clip-rule=\"{rule}\" d=\"{data}\"/></clipPath><g clip-path=\"url(#{id})\">").ok()
    }
    fn paint(&mut self, path: &mut Path, op: &[u8], paint: Paint) -> Option<()> {
        if matches!(op, b"s" | b"b" | b"b*") {
            path.data.push('Z')
        }
        let fill =
            matches!(op, b"f" | b"f*" | b"F" | b"b" | b"b*" | b"B" | b"B*") && paint.alpha > 0.;
        let stroke =
            matches!(op, b"s" | b"S" | b"b" | b"b*" | b"B" | b"B*") && paint.line_alpha > 0.;
        if !path.data.is_empty() && (fill || stroke) {
            write!(self.svg, "<path d=\"{}\"", path.data).ok()?;
            if fill {
                write!(
                    self.svg,
                    " fill=\"#{:06x}\" fill-opacity=\"{}\"",
                    paint.fill, paint.alpha
                )
                .ok()?;
                if op.ends_with(b"*") {
                    self.svg.push_str(" fill-rule=\"evenodd\"")
                }
            } else {
                self.svg.push_str(" fill=\"none\"")
            }
            if stroke {
                write!(self.svg," stroke=\"#{:06x}\" stroke-opacity=\"{}\" stroke-width=\"{}\" stroke-linejoin=\"{}\" stroke-linecap=\"{}\"",paint.stroke,paint.line_alpha,paint.width,paint.join,paint.cap).ok()?;
            }
            paint.blend(&mut self.svg);
            self.svg.push_str("/>")
        }
        if let Some(rule) = path.clip.take() {
            self.clip(&path.data, rule)?
        }
        path.data.clear();
        Some(())
    }
    fn shade(&mut self, raw: &'a [u8], paint: Paint) -> Option<()> {
        if paint.alpha <= 0. {
            return Some(());
        }
        let shade = self.dict(raw)?;
        let id = self.serial();
        match shade.num(b"/ShadingType")? as u8 {
            2 => {
                let [x, y, u, v] = numbers::<4>(shade.field(b"/Coords")?)?;
                write!(self.svg,"<linearGradient id=\"{id}\" gradientUnits=\"userSpaceOnUse\" x1=\"{x}\" y1=\"{y}\" x2=\"{u}\" y2=\"{v}\">").ok()?;
            }
            3 => {
                let [fx, fy, r0, x, y, r] = numbers::<6>(shade.field(b"/Coords")?)?;
                if r <= 0. || r0 != 0. {
                    return None;
                }
                write!(self.svg,"<radialGradient id=\"{id}\" gradientUnits=\"userSpaceOnUse\" fx=\"{fx}\" fy=\"{fy}\" cx=\"{x}\" cy=\"{y}\" r=\"{r}\">").ok()?;
            }
            _ => return None,
        }
        let (function, tail) = self.reader.object(shade.id(b"/Function")?)?;
        match function.num(b"/FunctionType")? as u8 {
            0 => {
                // One-dimensional sampled gradients. Retain a bounded set
                // of stops and let SVG interpolate in component space.
                if function.num(b"/BitsPerSample")? != 8. {
                    return None;
                }
                let [count] = numbers::<1>(function.field(b"/Size")?)?;
                let count = count as usize;
                if !(2..=65536).contains(&count) {
                    return None;
                }
                let data = self.reader.stream_bytes(&function, tail)?;
                let channels = data.len() / count;
                if channels * count != data.len() || !matches!(channels, 1 | 3 | 4) {
                    return None;
                }
                let steps = (count - 1).min(32);
                for i in 0..=steps {
                    let index = (count - 1) * i / steps;
                    let mut components = [0.; 4];
                    for j in 0..channels {
                        components[j] = f64::from(data[index * channels + j]) / 255.
                    }
                    let rgb = color(&components[..channels])?;
                    write!(
                        self.svg,
                        "<stop offset=\"{:.4}\" stop-color=\"#{rgb:06x}\"/>",
                        index as f64 / (count - 1) as f64
                    )
                    .ok()?;
                }
            }
            2 if function.num(b"/N") == Some(1.) => {
                for (offset, key) in [b"/C0", b"/C1"].iter().enumerate() {
                    let rgb = color(&numbers::<3>(function.field(*key)?)?)?;
                    write!(
                        self.svg,
                        "<stop offset=\"{offset}\" stop-color=\"#{rgb:06x}\"/>"
                    )
                    .ok()?;
                }
            }
            _ => return None,
        }
        self.svg
            .push_str(if shade.num(b"/ShadingType") == Some(2.) {
                "</linearGradient>"
            } else {
                "</radialGradient>"
            });
        // Shadings are painted into the current clipping path.
        write!(self.svg,"<rect x=\"-32768\" y=\"-32768\" width=\"65536\" height=\"65536\" fill=\"url(#{id})\" fill-opacity=\"{}\"",paint.alpha).ok()?;
        paint.blend(&mut self.svg);
        self.svg.push_str("/>");
        Some(())
    }

    fn graphics_state(&mut self, raw: &'a [u8], p: &mut Paint) -> Option<()> {
        let dict = self.dict(raw)?;
        if let Some(a) = dict.num(b"/ca") {
            p.alpha = a.clamp(0., 1.)
        }
        if let Some(a) = dict.num(b"/CA") {
            p.line_alpha = a.clamp(0., 1.)
        }
        p.blend = match dict.field(b"/BM") {
            Some(b"/Multiply") => "multiply",
            Some(b"/Overlay") => "overlay",
            Some(b"/SoftLight") => "soft-light",
            Some(b"/Screen") => "screen",
            Some(b"/Normal") => "",
            _ => p.blend,
        };
        if let Some(raw) = dict.field(b"/SMask").filter(|s| *s != b"/None") {
            let mask = self.dict(raw)?;
            let id = self.serial();
            let kind = if mask.field(b"/S") == Some(b"/Alpha") {
                "alpha"
            } else {
                "luminance"
            };
            write!(self.svg,"<mask id=\"{id}\" style=\"mask-type:{kind}\" maskUnits=\"userSpaceOnUse\" x=\"-16384\" y=\"-16384\" width=\"32768\" height=\"32768\">").ok()?;
            self.form(mask.id(b"/G")?, Paint::INITIAL)?;
            self.group()?;
            write!(self.svg, "</mask><g mask=\"url(#{id})\">").ok()?;
        }
        Some(())
    }
    fn form(&mut self, id: usize, mut paint: Paint) -> Option<()> {
        self.forms += 1;
        if self.forms > MAX_FORMS
            || self.reader.visited.len() >= 16
            || !self.reader.visited.insert(id)
        {
            return None;
        }
        let layers = self.layers;
        let (dict, tail) = self.reader.object(id)?;
        let data = self.reader.stream_bytes(&dict, tail)?;
        match dict.field(b"/Subtype")? {
            b"/Form" => {
                if dict.field(b"/Group").is_some() && (paint.alpha < 1. || !paint.blend.is_empty())
                {
                    self.group()?;
                    write!(self.svg, "<g opacity=\"{}\"", paint.alpha).ok()?;
                    paint.blend(&mut self.svg);
                    self.svg.push('>');
                    paint.alpha = 1.;
                    paint.line_alpha = 1.;
                    paint.blend = "";
                }
                if let Some(matrix) = dict.field(b"/Matrix") {
                    self.matrix(&numbers::<6>(matrix)?)?
                }
                // Quartz uses near-Int32 extrema for an unbounded form.
                // Never turn them into gigantic browser raster surfaces.
                let mut bounds = Tokens(dict.field(b"/BBox")?);
                bounds.expect(b"[")?;
                let mut coords = [0.; 4];
                for v in &mut coords {
                    *v = limited(bounds.token()?, 2_147_483_648.)?.clamp(-32768., 32768.)
                }
                bounds.expect(b"]")?;
                let [x, y, r, t] = coords;
                if coords != [-32768., -32768., 32768., 32768.] {
                    self.clip(&format!("M{x} {y}H{r}V{t}H{x}Z"), false)?;
                }
                let resources = if let Some(raw) = dict.field(b"/Resources") {
                    self.dict(raw)?
                } else {
                    Dict::new()
                };
                self.render(&resources, &data, paint)?;
            }
            b"/Image" => self.image(&dict, &data, paint)?,
            _ => return None,
        }
        self.pop(layers);
        self.reader.visited.remove(&id);
        Some(())
    }
    fn render(&mut self, resources: &Dict<'a>, bytes: &[u8], mut p: Paint) -> Option<()> {
        let resource = |s: &mut Self, key: &[u8]| -> Option<Dict<'a>> {
            if let Some(raw) = resources.field(key) {
                s.dict(raw)
            } else {
                Some(Dict::new())
            }
        };
        let objects = resource(self, b"/XObject")?;
        let states = resource(self, b"/ExtGState")?;
        let shades = resource(self, b"/Shading")?;
        let layers = self.layers;
        let mut stack = Vec::new();
        let mut path = Path::default();
        let mut tokens = Tokens(bytes);
        let mut name = None;
        let mut n = Vec::with_capacity(8);
        tokens.skip();
        while !tokens.0.is_empty() {
            self.ops += 1;
            if self.ops > MAX_OPS || self.svg.len() > MAX_SVG {
                return None;
            }
            let t = tokens.token()?;
            if t.len() > 256 {
                return None;
            }
            match t {
                b"q" => {
                    if stack.len() >= MAX_STATES {
                        return None;
                    }
                    stack.push((p, self.layers))
                }
                b"Q" => {
                    let (prior, level) = stack.pop()?;
                    p = prior;
                    self.pop(level)
                }
                b"cm" => self.matrix(&n)?,
                b"w" => p.width = n.first()?.clamp(0.01, 4096.),
                b"J" => p.cap = *["butt", "round", "square"].get(*n.first()? as usize)?,
                b"j" => p.join = *["miter", "round", "bevel"].get(*n.first()? as usize)?,
                b"m" | b"l" | b"c" | b"h" | b"v" | b"y" | b"re" | b"W" | b"W*" => {
                    path.draw(t, &n)?
                }
                b"n" | b"f" | b"f*" | b"F" | b"b" | b"b*" | b"B" | b"B*" | b"S" | b"s" => {
                    self.paint(&mut path, t, p)?
                }
                b"sc" | b"scn" | b"rg" | b"g" | b"k" => p.fill = color(&n)?,
                b"SC" | b"SCN" | b"RG" | b"G" | b"K" => p.stroke = color(&n)?,
                b"gs" => self.graphics_state(states.field(name?)?, &mut p)?,
                b"sh" => self.shade(shades.field(name?)?, p)?,
                b"Do" => self.form(objects.id(name?)?, p)?,
                b"TL" | b"ri" | b"i" | b"cs" | b"CS" | b"M" | b"BMC" | b"BDC" | b"EMC" => (),
                _ if t.starts_with(b"/") => {
                    name = Some(t);
                    tokens.skip();
                    continue;
                }
                _ => {
                    if n.len() >= 8 {
                        return None;
                    }
                    n.push(number(t)?);
                    tokens.skip();
                    continue;
                }
            }
            name = None;
            n.clear();
            tokens.skip();
        }
        self.pop(layers);
        (stack.is_empty() && self.svg.len() <= MAX_SVG).then_some(())
    }
    fn image(&mut self, dict: &Dict<'a>, data: &[u8], paint: Paint) -> Option<()> {
        let (w, h) = bitmap_size(dict)?;
        let bytes = data.len();
        let count = w * h;
        if bytes != count && bytes != count * 3 {
            return None;
        }
        let mut mask = None;
        if let Some(id) = dict.id(b"/SMask") {
            let (alpha, tail) = self.reader.object(id)?;
            if bitmap_size(&alpha)? != (w, h) || alpha.field(b"/ColorSpace")? != b"/DeviceGray" {
                return None;
            }
            let data = self.reader.stream_bytes(&alpha, tail)?;
            if data.len() != count {
                return None;
            }
            mask = Some(data)
        }
        let rgba = bytes == count * 3;
        let stride = if rgba { 4 } else { 2 };
        if self.svg.len() + (count * stride + h) * 4 / 3 > MAX_SVG {
            return None;
        }
        let mut raster = Vec::with_capacity(count * stride + h);
        for (i, chunk) in data.chunks_exact(stride - 1).enumerate() {
            if i % w == 0 {
                raster.push(0)
            }
            raster.extend_from_slice(chunk);
            raster.push(mask.as_ref().map_or(255, |m| m[i]));
        }
        // The only data URI allowed here is a new, bounded PNG made
        // from validated pixels. No source image or ancillary chunks.
        let bitmap = png(w, h, rgba, &raster);
        write!(self.svg,"<image transform=\"matrix(1 0 0 -1 0 1)\" width=\"1\" height=\"1\" preserveAspectRatio=\"none\" opacity=\"{}\"",paint.alpha).ok()?;
        paint.blend(&mut self.svg);
        self.svg.push_str(" href=\"data:image/png;base64,");
        base64(&mut self.svg, &bitmap);
        self.svg.push_str("\"/>");
        Some(())
    }
}

fn bitmap_size(dict: &Dict<'_>) -> Option<(usize, usize)> {
    let w = super::integer(dict.field(b"/Width")?)?;
    let h = super::integer(dict.field(b"/Height")?)?;
    if dict.num(b"/BitsPerComponent")? != 8.
        || dict.field(b"/Decode").is_some()
        || w == 0
        || h == 0
        || w > 4096
        || h > 4096
        || w * h > 524288
    {
        return None;
    }
    Some((w, h))
}
fn base64(out: &mut String, data: &[u8]) {
    const TABLE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for bytes in data.chunks(3) {
        let n = u32::from_be_bytes([
            0,
            bytes[0],
            bytes.get(1).copied().unwrap_or(0),
            bytes.get(2).copied().unwrap_or(0),
        ]);
        for i in 0..4 {
            out.push(if i > bytes.len() {
                '='
            } else {
                TABLE[((n >> (18 - i * 6)) & 63) as usize] as char
            })
        }
    }
}
fn png(w: usize, h: usize, rgba: bool, pixels: &[u8]) -> Vec<u8> {
    fn chunk(out: &mut Vec<u8>, name: &[u8; 4], data: &[u8]) {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(data);
        let mut crc = u32::MAX;
        for b in name.iter().chain(data) {
            crc ^= u32::from(*b);
            for _ in 0..8 {
                crc = if crc & 1 != 0 {
                    (crc >> 1) ^ 0xedb88320
                } else {
                    crc >> 1
                }
            }
        }
        out.extend_from_slice(&(!crc).to_be_bytes());
    }
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut header = Vec::new();
    header.extend_from_slice(&(w as u32).to_be_bytes());
    header.extend_from_slice(&(h as u32).to_be_bytes());
    header.extend_from_slice(&[8, if rgba { 6 } else { 4 }, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &header);
    // Stored DEFLATE blocks avoid a second compression pass in the UI.
    let mut z = vec![0x78, 0x01];
    let (mut a, mut b) = (1u32, 0u32);
    let blocks = pixels.chunks(65535);
    let total = blocks.len();
    for (i, block) in blocks.enumerate() {
        let n = block.len() as u16;
        z.push((i + 1 == total) as u8);
        z.extend_from_slice(&n.to_le_bytes());
        z.extend_from_slice(&(!n).to_le_bytes());
        z.extend_from_slice(block);
        for &byte in block {
            a = (a + u32::from(byte)) % 65521;
            b = (b + a) % 65521
        }
    }
    z.extend_from_slice(&(b << 16 | a).to_be_bytes());
    chunk(&mut out, b"IDAT", &z);
    chunk(&mut out, b"IEND", &[]);
    out
}
