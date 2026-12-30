//! PDF text matrices and UTF-16 ranges, only collected for PDFKit callers
//! that ask for page or selection geometry. See ISO 32000-1 sections 9.3–9.4.
//! Page coordinates come from the document. In the absence of supported
//! embedded font metrics, advance widths and ascenders are estimates.
use super::{number, numbers, Dict, MAX_DEPTH, MAX_PAGES};

const RUN_BYTES: usize = 32;
const HEADER_BYTES: usize = 40;
const MAX_RUNS: usize = 128 * 1024;
type Rect = [f64; 4];

#[derive(Default, Clone, Copy)]
pub(super) struct Boxes {
    media: Option<Rect>,
    crop: Option<Rect>,
}
impl Boxes {
    pub(super) fn inherit(mut self, dict: &Dict<'_>) -> Self {
        let rect = |key: &[u8]| -> Option<Rect> {
            let [x, y, r, t] = numbers(dict.get(key)?)?;
            (r > x && t > y).then_some([x, y, r - x, t - y])
        };
        self.media = rect(b"/MediaBox").or(self.media);
        self.crop = rect(b"/CropBox").or(self.crop);
        self
    }
}
#[derive(Clone, Copy)]
struct Matrix([f64; 6]);
impl Default for Matrix {
    fn default() -> Self {
        Self([1., 0., 0., 1., 0., 0.])
    }
}
impl Matrix {
    fn concat(self, other: Self) -> Self {
        let [a, b, c, d, e, f] = self.0;
        let [u, v, w, z, x, y] = other.0;
        Self([
            a * u + c * v,
            b * u + d * v,
            a * w + c * z,
            b * w + d * z,
            a * x + c * y + e,
            b * x + d * y + f,
        ])
    }
    fn offset(self, x: f64, y: f64) -> Self {
        let [a, b, c, d, e, f] = self.0;
        Self([a, b, c, d, a * x + c * y + e, b * x + d * y + f])
    }
}
#[derive(Clone, Copy)]
struct Style {
    page: Matrix,
    size: f64,
    scale: f64,
    leading: f64,
    rise: f64,
    character: f64,
    word: f64,
    mono: bool,
}
impl Default for Style {
    fn default() -> Self {
        Self {
            page: Matrix::default(),
            size: 12.,
            scale: 1.,
            leading: 0.,
            rise: 0.,
            character: 0.,
            word: 0.,
            mono: false,
        }
    }
}
#[derive(Default)]
struct Cursor {
    style: Style,
    stack: Vec<Style>,
    line: Matrix,
    text: Matrix,
    utf16: usize,
    byte: usize,
}
impl Cursor {
    fn offset(&mut self, x: f64, y: f64) {
        self.line = self.line.offset(x, y);
        self.text = self.line;
    }
}
#[derive(Default)]
pub(super) struct Document {
    bytes: Vec<u8>,
    header: usize,
    runs: usize,
    begin: usize,
    cursor: Cursor,
}
impl Document {
    pub(super) fn begin(&mut self, boxes: Boxes, start: usize) {
        self.begin = start;
        self.header = self.bytes.len();
        self.cursor = Cursor {
            byte: start,
            ..Default::default()
        };
        // Each page starts with its text byte length (excluding NUL), run
        // count, media rect and crop rect. Integer and float fields are LE.
        self.bytes.extend_from_slice(&[0; 8]);
        let media = boxes.media.unwrap_or([0., 0., 612., 792.]);
        for n in media.into_iter().chain(boxes.crop.unwrap_or(media)) {
            self.bytes.extend_from_slice(&(n as f32).to_le_bytes());
        }
    }
    pub(super) fn end(&mut self, last: usize) {
        let p = self.header;
        let count = (self.bytes.len() - p - HEADER_BYTES) / RUN_BYTES;
        self.bytes[p..p + 4].copy_from_slice(&((last - self.begin) as u32).to_le_bytes());
        self.bytes[p + 4..p + 8].copy_from_slice(&(count as u32).to_le_bytes());
    }
    pub(super) fn append(self, pages: &mut Vec<u8>) {
        debug_assert!(self.bytes.len() <= MAX_RUNS * RUN_BYTES + MAX_PAGES * HEADER_BYTES);
        let len = pages.len() as u32;
        pages.extend_from_slice(&self.bytes);
        pages.extend_from_slice(&len.to_le_bytes());
    }
    pub(super) fn apply(&mut self, op: &[u8], args: [&[u8]; 6], active: bool) -> Option<()> {
        let c = &mut self.cursor;
        let matrix = || -> Option<Matrix> {
            let [a, b, c, d, e, f] = args;
            Some(Matrix([
                number(a)?,
                number(b)?,
                number(c)?,
                number(d)?,
                number(e)?,
                number(f)?,
            ]))
        };
        match op {
            b"q" => {
                if c.stack.len() >= MAX_DEPTH {
                    return None;
                }
                c.stack.push(c.style);
            }
            b"Q" => c.style = c.stack.pop().unwrap_or_default(),
            b"cm" => c.style.page = c.style.page.concat(matrix()?),
            b"BT" => {
                c.line = Matrix::default();
                c.text = c.line;
            }
            b"Tf" => {
                c.style.size = number(args[5])?;
                c.style.mono = matches!(args[4], b"/Courier" | b"/Courier-Bold");
            }
            b"TL" => c.style.leading = number(args[5])?,
            b"Ts" => c.style.rise = number(args[5])?,
            b"Tz" => c.style.scale = number(args[5])? / 100.,
            b"Tc" => c.style.character = number(args[5])?,
            b"Tw" => c.style.word = number(args[5])?,
            b"Tm" if active => {
                c.line = matrix()?;
                c.text = c.line;
            }
            b"Td" | b"TD" if active => {
                let y = number(args[5])?;
                if op == b"TD" {
                    c.style.leading = -y;
                }
                c.offset(number(args[4])?, y);
            }
            b"T*" | b"'" | b"\"" if active => {
                if op == b"\"" {
                    c.style.word = number(args[3])?;
                    c.style.character = number(args[4])?;
                }
                c.offset(0., -c.style.leading);
            }
            _ => {}
        }
        Some(())
    }
    pub(super) fn kern(&mut self, units: f64) {
        let c = &mut self.cursor;
        c.text = c
            .text
            .offset(-units * c.style.size * c.style.scale / 1000., 0.);
    }
    pub(super) fn show(&mut self, out: &[u8], start: usize) -> Option<()> {
        if self.runs >= MAX_RUNS {
            return Some(());
        }
        let c = &mut self.cursor;
        // Between text-show operations the extractor adds only ASCII
        // separators. UTF-16 is what NSString and NSRange use on iOS.
        c.utf16 += start.checked_sub(c.byte)?;
        c.byte = out.len();
        let value = std::str::from_utf8(&out[start..]).ok()?;
        let s = c.style;
        let mut pos = c.utf16;
        let mut span = 0.;
        let mut distance = 0.;
        let m = s.page.concat(c.text);
        let [a, b, h, k, x, y] = m.offset(0., s.rise - s.size * 0.2).0;
        let mut flush = |from: usize, to: usize, offset: f64, end: f64| {
            if self.runs >= MAX_RUNS || to <= from {
                return;
            }
            let bounds = [
                x + a * offset,
                y + b * offset,
                a * (end - offset),
                b * (end - offset),
                h * s.size,
                k * s.size,
            ];
            if bounds.iter().any(|n| !n.is_finite() || n.abs() > 1.0e8) {
                return;
            }
            self.runs += 1;
            self.bytes.extend_from_slice(&(from as u32).to_le_bytes());
            self.bytes.extend_from_slice(&(to as u32).to_le_bytes());
            for n in bounds {
                self.bytes.extend_from_slice(&(n as f32).to_le_bytes());
            }
        };
        for ch in value.chars() {
            let width = match ch {
                _ if s.mono => 0.6,
                ' ' | '.' | ',' | ':' | ';' | '!' | 'i' | 'l' | 'I' | '\'' => 0.278,
                'w' | 'm' | 'M' | 'W' | '@' => 0.84,
                _ if ch as u32 >= 0x2e80 => 1.,
                _ if ch.is_ascii_uppercase() => 0.667,
                _ => 0.556,
            };
            // One supplementary scalar occupies two UTF-16 units but
            // advances the baseline only once. Isolate it so interpolating
            // the range of the preceding word doesn't move either glyph.
            let supplementary = ch.len_utf16() == 2;
            if ch.is_whitespace() || supplementary {
                flush(pos, c.utf16, span, distance);
                pos = c.utf16;
                span = distance;
            }
            distance +=
                (s.size * width + s.character + if ch == ' ' { s.word } else { 0. }) * s.scale;
            c.utf16 += ch.len_utf16();
            if supplementary {
                flush(pos, c.utf16, span, distance);
            }
            if ch.is_whitespace() || supplementary {
                pos = c.utf16;
                span = distance
            }
        }
        flush(pos, c.utf16, span, distance);
        c.text = c.text.offset(distance, 0.);
        Some(())
    }
}
