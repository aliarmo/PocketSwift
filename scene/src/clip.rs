//! Convert the same packed path used by Canvas to a CSS clip path.
//! Keep the packed words for scene diffing. Format only changed nodes.
//! Neither strings nor app-supplied CSS travel in the command stream.
use std::fmt::Write;

pub(super) const TAG: u32 = 0xff435053;
const MAX_WORDS: usize = 32768;
const MAX_BYTES: usize = 256 * 1024;

fn number(words: &mut std::slice::Iter<'_, u32>) -> Option<f32> {
    let x = f32::from_bits(*words.next()?);
    if !x.is_finite() || x.abs() > 1_000_000.0 {
        return None;
    }
    // Suppress subpixel noise and negative zero in animated shapes.
    Some(if x.abs() < 0.0001 { 0.0 } else { x })
}

fn svg(data: &[u32]) -> Option<String> {
    if data.len() > MAX_WORDS || data.first() != Some(&TAG) {
        return None;
    }
    let mut words = data[1..].iter();
    let mut out = match words.next()? {
        0 => String::from("path "),
        1 => String::from("evenodd "),
        _ => return None,
    };
    let mut started = false;
    while let Some(&cmd) = words.next() {
        if !started && !matches!(cmd, 1..=3) {
            return None;
        }
        match cmd {
            1 | 2 => {
                let x = number(&mut words)?;
                let y = number(&mut words)?;
                let w = number(&mut words)?;
                let h = number(&mut words)?;
                if cmd == 1 {
                    write!(out, "M{x} {y}h{w}v{h}h{}Z", -w).ok()?;
                } else {
                    let (rx, ry) = (w.abs() / 2.0, h.abs() / 2.0);
                    let (right, mid) = (x + w, y + h / 2.0);
                    write!(
                        out,
                        "M{right} {mid}A{rx} {ry} 0 1 1 {x} {mid}A{rx} {ry} 0 1 1 {right} {mid}Z"
                    )
                    .ok()?;
                }
            }
            3..=6 => {
                let (tag, count) = match cmd {
                    3 => ('M', 2),
                    4 => ('L', 2),
                    5 => ('Q', 4),
                    _ => ('C', 6),
                };
                out.push(tag);
                for i in 0..count {
                    if i != 0 {
                        out.push(' ')
                    }
                    write!(out, "{}", number(&mut words)?).ok()?;
                }
            }
            7 => out.push('Z'),
            _ => return None,
        }
        if out.len() > MAX_BYTES {
            return None;
        }
        started = true
    }
    started.then_some(out)
}

pub(super) fn append_patch(out: &mut Vec<u32>, words: &[u32]) {
    let path = svg(words);
    // An empty or invalid clip must not expose the underlying content.
    let text = path.as_deref().unwrap_or("path M0 0Z");
    out.push(text.len() as u32);
    for part in text.as_bytes().chunks(4) {
        let mut word = [0; 4];
        word[..part.len()].copy_from_slice(part);
        out.push(u32::from_le_bytes(word));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mixed_commands_preserve_winding_and_control_order() {
        let f = f32::to_bits;
        let words = [
            TAG,
            1,
            1,
            f(1.),
            f(-2.),
            f(3.),
            f(4.),
            3,
            f(2.5),
            f(4.),
            4,
            f(-1.),
            f(0.),
            5,
            f(1.),
            f(2.),
            f(3.),
            f(4.),
            6,
            f(1.),
            f(2.),
            f(3.),
            f(4.),
            f(5.),
            f(6.),
            7,
        ];
        assert_eq!(
            svg(&words).unwrap(),
            "evenodd M1 -2h3v4h-3ZM2.5 4L-1 0Q1 2 3 4C1 2 3 4 5 6Z"
        );
        let ellipse = [TAG, 0, 2, f(0.), f(1.), f(10.), f(8.)];
        assert_eq!(
            svg(&ellipse).unwrap(),
            "path M10 5A5 4 0 1 1 0 5A5 4 0 1 1 10 5Z"
        );
    }
    #[test]
    fn malformed_nonfinite_empty_and_oversized_clips_are_closed() {
        let f = f32::to_bits;
        for words in [
            vec![TAG, 0],
            vec![TAG, 0, 6, 0],
            vec![TAG, 1, 3, 0, f(f32::INFINITY)],
            vec![TAG, 0, 3, f(f32::NAN), 0],
            vec![TAG, 0, 3, 0, 0, 91],
            vec![TAG, 0, 1, 0, 0, 1],
            vec![TAG, 0, 3, 0, 0]
                .into_iter()
                .chain(std::iter::repeat_n(7, MAX_WORDS))
                .collect(),
        ] {
            let mut out = vec![];
            append_patch(&mut out, &words);
            let bytes: Vec<_> = out[1..].iter().flat_map(|w| w.to_le_bytes()).collect();
            assert_eq!(&bytes[..out[0] as usize], b"path M0 0Z");
        }
    }
}
