//! A small read-only subset for text statements. Walk the page tree in its
//! declared order. Only inspect referenced page streams. No image OCR,
//! attachments, JavaScript, network access, encryption or incremental updates.
#[cfg(any(pocket_artwork, test))]
#[path = "pdf_art.rs"]
mod art;
#[path = "pdf_layout.rs"]
mod layout;
use super::{pdf_flate::inflate, MAX_BYTES, MAX_PAGES};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
const MAX_TEXT: usize = 4 * 1024 * 1024;
const MAX_OBJECTS: usize = 32768;
const MAX_STREAM: usize = 8 * 1024 * 1024;
const MAX_DICT: usize = 128 * 1024;
const MAX_DEPTH: usize = 32;
type Dict<'a> = BTreeMap<&'a [u8], &'a [u8]>;
fn number(token: &[u8]) -> Option<f64> {
    limited(token, 1_000_000.)
}
fn limited(token: &[u8], limit: f64) -> Option<f64> {
    if token.len() > 32 {
        return None;
    }
    let n = std::str::from_utf8(token).ok()?.parse::<f64>().ok()?;
    (n.abs() <= limit).then_some(n)
}
fn numbers<const N: usize>(data: &[u8]) -> Option<[f64; N]> {
    let mut tokens = Tokens(data);
    tokens.expect(b"[")?;
    let mut values = [0.; N];
    for n in &mut values {
        *n = number(tokens.token()?)?
    }
    tokens.expect(b"]")?;
    Some(values)
}
fn integer(raw: &[u8]) -> Option<usize> {
    if raw.is_empty() || raw.len() > 10 || !raw.iter().all(u8::is_ascii_digit) {
        return None;
    }
    std::str::from_utf8(raw).ok()?.parse().ok()
}
fn space(b: u8) -> bool {
    b == 0 || b.is_ascii_whitespace()
}
fn separator(b: u8) -> bool {
    space(b) || b"()<>[]{}/%".contains(&b)
}
fn hex(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}
#[derive(Clone, Copy)]
struct Tokens<'a>(&'a [u8]);
impl<'a> Tokens<'a> {
    fn byte(&mut self) -> Option<u8> {
        let (&b, rest) = self.0.split_first()?;
        self.0 = rest;
        Some(b)
    }
    fn skip(&mut self) {
        loop {
            while self.0.first().is_some_and(|b| space(*b)) {
                self.0 = &self.0[1..]
            }
            if !self.0.starts_with(b"%") {
                return;
            }
            self.0 = &self.0[self
                .0
                .iter()
                .position(|c| matches!(c, b'\n' | b'\r'))
                .unwrap_or(self.0.len())..]
        }
    }
    fn token(&mut self) -> Option<&'a [u8]> {
        self.skip();
        let raw = self.0;
        match self.byte()? {
            b'(' => {
                let mut nested = 1;
                while nested > 0 {
                    match self.byte()? {
                        b'\\' => {
                            self.byte()?;
                        }
                        b'(' => {
                            nested += 1;
                            if nested > MAX_DEPTH {
                                return None;
                            }
                        }
                        b')' => nested -= 1,
                        _ => {}
                    }
                }
            }
            b'<' if self.0.starts_with(b"<") => {
                self.byte()?;
            }
            b'>' if self.0.starts_with(b">") => {
                self.byte()?;
            }
            b'<' => self.0 = &self.0[self.0.iter().position(|&c| c == b'>')? + 1..],
            b'[' | b']' | b'>' | b')' => {}
            _ => {
                self.0 = &self.0[self
                    .0
                    .iter()
                    .position(|c| separator(*c))
                    .unwrap_or(self.0.len())..]
            }
        }
        Some(&raw[..raw.len() - self.0.len()])
    }
    fn number(&mut self) -> Option<usize> {
        integer(self.token()?)
    }
    fn expect(&mut self, token: &[u8]) -> Option<()> {
        (self.token()? == token).then_some(())
    }
    fn reference(&mut self) -> Option<usize> {
        let id = self.number()?;
        self.expect(b"0")?;
        self.expect(b"R")?;
        Some(id)
    }
    fn value(&mut self) -> Option<&'a [u8]> {
        self.skip();
        let raw = self.0;
        let first = self.token()?;
        if matches!(first, b"[" | b"<<") {
            let mut many = 1;
            while many != 0 {
                match self.token()? {
                    b"[" | b"<<" => {
                        many += 1;
                        if many > MAX_DEPTH {
                            return None;
                        }
                    }
                    b"]" | b">>" => many -= 1,
                    _ => {}
                }
            }
        } else if integer(first).is_some() {
            let mut probe = *self;
            if probe.expect(b"0").is_some() && probe.expect(b"R").is_some() {
                *self = probe
            }
        }
        Some(&raw[..raw.len() - self.0.len()])
    }
    fn dictionary(&mut self) -> Option<Dict<'a>> {
        self.expect(b"<<")?;
        let mut dict = Dict::new();
        loop {
            let key = self.token()?;
            if key == b">>" {
                return Some(dict);
            }
            if !key.starts_with(b"/") || key.contains(&b'#') || dict.len() >= 1024 {
                return None;
            }
            if dict.insert(key, self.value()?).is_some() {
                return None;
            }
        }
    }
}
fn ascii85(input: &[u8], limit: usize) -> Option<Vec<u8>> {
    let mut output = Vec::new();
    let mut code = 0u64;
    let mut count = 0;
    let mut source = input.iter().copied().filter(|b| !space(*b));
    while let Some(c) = source.next() {
        match c {
            b'~' => {
                if source.next() != Some(b'>') || source.next().is_some() || count == 1 {
                    return None;
                }
                if count != 0 {
                    for _ in count..5 {
                        code = code * 85 + 84
                    }
                    let tail = u32::try_from(code).ok()?.to_be_bytes();
                    output.extend_from_slice(&tail[..count - 1])
                }
                return (output.len() <= limit).then_some(output);
            }
            b'z' if count == 0 => output.extend_from_slice(&[0; 4]),
            b'!'..=b'u' => {
                code = code * 85 + (c - b'!') as u64;
                count += 1;
                if count == 5 {
                    output.extend_from_slice(&u32::try_from(code).ok()?.to_be_bytes());
                    code = 0;
                    count = 0
                }
            }
            _ => return None,
        }
        if output.len() > limit {
            return None;
        }
    }
    None
}

struct Reader<'a> {
    source: &'a [u8],
    objects: BTreeMap<usize, usize>,
    visited: BTreeSet<usize>,
    pages: Vec<u8>,
    layout: Option<layout::Document>,
    count: usize,
    remaining: usize,
}
fn open(input: &[u8]) -> Option<(Reader<'_>, usize)> {
    if input.len() > MAX_BYTES || !input.starts_with(b"%PDF-") {
        return None;
    }
    let tail = &input[input.len().saturating_sub(1024)..];
    let start = tail.windows(9).rposition(|s| s == b"startxref")? + 9;
    let offset = Tokens(&tail[start..]).number()?;
    let mut cursor = Tokens(input.get(offset..)?);
    cursor.expect(b"xref")?;
    let mut objects = BTreeMap::new();
    let mut left = MAX_OBJECTS;
    loop {
        let first = cursor.token()?;
        if first == b"trailer" {
            break;
        }
        let first = integer(first)?;
        let count = cursor.number()?;
        if count > left || count == 0 {
            return None;
        }
        left -= count;
        for i in 0..count {
            let address = cursor.number()?;
            let generation = cursor.number()?;
            match cursor.token()? {
                b"n" if address < offset && generation == 0 => {
                    if objects.insert(first.checked_add(i)?, address).is_some() {
                        return None;
                    }
                }
                b"f" => {}
                _ => return None,
            }
        }
    }
    let trailer = cursor.dictionary()?;
    if [b"/Encrypt".as_slice(), b"/Prev", b"/XRefStm"]
        .iter()
        .any(|key| trailer.contains_key(*key))
    {
        return None;
    }
    let root = Tokens(trailer.get(b"/Root".as_slice())?).reference()?;
    let mut reader = Reader {
        source: &input[..offset],
        objects,
        visited: BTreeSet::new(),
        pages: Vec::new(),
        layout: None,
        count: 0,
        remaining: 2 * MAX_BYTES,
    };
    let (catalog, _) = reader.object(root)?;
    if *catalog.get(b"/Type".as_slice())? != b"/Catalog" {
        return None;
    }
    let pages = Tokens(catalog.get(b"/Pages".as_slice())?).reference()?;
    Some((reader, pages))
}
fn extract(input: &[u8]) -> Option<Vec<u8>> {
    extract_document(input, false)
}
fn extract_document(input: &[u8], positions: bool) -> Option<Vec<u8>> {
    let (mut reader, pages) = open(input)?;
    reader.layout = positions.then(layout::Document::default);
    reader.visit(pages, 0, layout::Boxes::default())?;
    if let Some(data) = reader.layout {
        data.append(&mut reader.pages)
    }
    (reader.count != 0).then_some(reader.pages)
}
impl<'a> Reader<'a> {
    fn object(&mut self, id: usize) -> Option<(Dict<'a>, &'a [u8])> {
        let source = self.source.get(*self.objects.get(&id)?..)?;
        let header = &source[..source.len().min(MAX_DICT)];
        let mut cursor = Tokens(header);
        if cursor.number()? != id {
            return None;
        }
        cursor.expect(b"0")?;
        cursor.expect(b"obj")?;
        let dict = cursor.dictionary()?;
        let len = header.len() - cursor.0.len();
        self.remaining = self.remaining.checked_sub(len)?;
        Some((dict, &source[len..]))
    }
    fn visit(&mut self, id: usize, depth: usize, mut boxes: layout::Boxes) -> Option<()> {
        if depth > MAX_DEPTH || !self.visited.insert(id) {
            return None;
        }
        let (dict, _) = self.object(id)?;
        if self.layout.is_some() {
            boxes = boxes.inherit(&dict)
        }
        match *dict.get(b"/Type".as_slice())? {
            b"/Pages" => {
                let mut children = Tokens(dict.get(b"/Kids".as_slice())?);
                children.expect(b"[")?;
                children.skip();
                while !children.0.starts_with(b"]") {
                    self.visit(children.reference()?, depth + 1, boxes)?;
                    children.skip()
                }
            }
            b"/Page" => {
                if self.count >= MAX_PAGES {
                    return None;
                }
                let begin = self.pages.len();
                if let Some(data) = &mut self.layout {
                    data.begin(boxes, begin)
                }
                if let Some(data) = dict.get(b"/Contents".as_slice()) {
                    let mut streams = Tokens(data);
                    if data.starts_with(b"[") {
                        streams.expect(b"[")?;
                        streams.skip();
                        while !streams.0.starts_with(b"]") {
                            self.stream(streams.reference()?)?;
                            streams.skip()
                        }
                    } else {
                        self.stream(streams.reference()?)?
                    }
                }
                while self.pages.last().is_some_and(|c| space(*c)) && self.pages.len() > begin {
                    self.pages.pop();
                }
                if self.pages.len() >= MAX_TEXT {
                    return None;
                }
                if let Some(data) = &mut self.layout {
                    data.end(self.pages.len())
                }
                self.pages.push(0);
                self.count += 1
            }
            _ => return None,
        }
        Some(())
    }
    fn stream(&mut self, id: usize) -> Option<()> {
        let (dict, tail) = self.object(id)?;
        let data = self.stream_bytes(&dict, tail)?;
        text(&data, &mut self.pages, self.layout.as_mut())
    }
    fn stream_bytes(
        &mut self,
        dict: &Dict<'a>,
        tail: &'a [u8],
    ) -> Option<std::borrow::Cow<'a, [u8]>> {
        if dict.contains_key(b"/F".as_slice()) || dict.contains_key(b"/DecodeParms".as_slice()) {
            return None;
        }
        // Bound whitespace or comments between a dictionary and a stream.
        // Repeated indirect references must not rescan the rest of a file.
        let prefix = &tail[..tail.len().min(256)];
        let mut cursor = Tokens(prefix);
        cursor.expect(b"stream")?;
        if cursor.0.starts_with(b"\r") {
            cursor.byte()?;
        }
        if cursor.byte()? != b'\n' {
            return None;
        }
        let cursor = Tokens(&tail[prefix.len() - cursor.0.len()..]);
        let n = integer(dict.get(b"/Length".as_slice())?)?;
        if n > MAX_STREAM {
            return None;
        }
        self.remaining = self.remaining.checked_sub(n + 1)?;
        let mut data = std::borrow::Cow::Borrowed(cursor.0.get(..n)?);
        let rest = &cursor.0[n..];
        let mut end = Tokens(&rest[..rest.len().min(32)]);
        end.expect(b"endstream")?;
        if let Some(filters) = dict.get(b"/Filter".as_slice()) {
            let mut tokens = Tokens(filters);
            let array = filters.starts_with(b"[");
            if array {
                tokens.expect(b"[")?;
            }
            let mut count = 0;
            loop {
                let filter = tokens.token()?;
                if array && filter == b"]" {
                    break;
                }
                count += 1;
                if count > 2 {
                    return None;
                }
                let limit = MAX_STREAM.min(self.remaining);
                let decoded = match filter {
                    b"/ASCII85Decode" | b"/A85" => ascii85(&data, limit)?,
                    b"/FlateDecode" | b"/Fl" => inflate(&data, limit)?,
                    _ => return None,
                };
                self.remaining = self.remaining.checked_sub(decoded.len())?;
                data = std::borrow::Cow::Owned(decoded);
                if !array {
                    break;
                }
            }
        }
        Some(data)
    }
}

fn string_bytes(token: &[u8]) -> Option<Vec<u8>> {
    if token.len() < 2 || token.len() > 2 * MAX_TEXT {
        return None;
    }
    let mut source = Tokens(&token[1..token.len() - 1]);
    let mut bytes = Vec::new();
    match token[0] {
        b'<' => {
            let mut high = None;
            for &c in source.0 {
                if space(c) {
                    continue;
                }
                let byte = hex(c)?;
                if let Some(n) = high.take() {
                    bytes.push(n << 4 | byte)
                } else {
                    high = Some(byte)
                }
            }
            if let Some(n) = high {
                bytes.push(n << 4)
            }
        }
        b'(' => {
            while let Some(mut c) = source.byte() {
                if c == b'\\' {
                    c = match source.byte()? {
                        b'n' => b'\n',
                        b'r' => b'\r',
                        b't' => b'\t',
                        b'b' => 8,
                        b'f' => 12,
                        b'\n' => continue,
                        b'\r' => {
                            if source.0.starts_with(b"\n") {
                                source.byte()?;
                            }
                            continue;
                        }
                        value @ b'0'..=b'7' => {
                            let mut v = value - b'0';
                            for _ in 0..2 {
                                if !matches!(source.0.first(), Some(b'0'..=b'7')) {
                                    break;
                                }
                                v = (v << 3) | (source.byte()? - b'0')
                            }
                            v
                        }
                        value => value,
                    };
                }
                bytes.push(c)
            }
        }
        _ => return None,
    }
    Some(bytes)
}
fn show(
    token: &[u8],
    wide: bool,
    out: &mut Vec<u8>,
    layout: Option<&mut layout::Document>,
) -> Option<()> {
    let start = out.len();
    const ANSI: &str = "€�‚ƒ„…†‡ˆ‰Š‹Œ�Ž��‘’“”•–—˜™š›œ�žŸ";
    let bytes = string_bytes(token)?;
    let mut add = |ch: char| -> Option<()> {
        if ch == '\0' {
            return None;
        }
        if out.len() + ch.len_utf8() > MAX_TEXT {
            return None;
        }
        out.extend_from_slice(ch.encode_utf8(&mut [0; 4]).as_bytes());
        Some(())
    };
    if bytes.starts_with(&[254, 255]) || (wide && token.starts_with(b"<")) {
        let data = bytes.strip_prefix(&[254, 255]).unwrap_or(&bytes);
        if data.len() % 2 != 0 {
            return None;
        }
        for ch in char::decode_utf16(
            data.chunks_exact(2)
                .map(|c| u16::from_be_bytes([c[0], c[1]])),
        ) {
            add(ch.ok()?)?
        }
    } else {
        for b in bytes {
            add(if (128..160).contains(&b) {
                ANSI.chars().nth((b - 128) as usize)?
            } else {
                char::from(b)
            })?
        }
    }
    if let Some(recorder) = layout {
        recorder.show(out, start)?
    }
    Some(())
}
fn text(
    content: &[u8],
    out: &mut Vec<u8>,
    mut layout: Option<&mut layout::Document>,
) -> Option<()> {
    let mut scan = Tokens(content);
    let mut active = false;
    let mut wide = false;
    let mut line = out.len();
    let mut prev: &[u8] = b"";
    let mut before = prev;
    let mut operands = [prev; 6];
    let newline = |out: &mut Vec<u8>, line: &mut usize| {
        if out.len() > *line && !out.ends_with(b"\n") {
            out.push(b'\n')
        }
        *line = out.len();
    };
    loop {
        scan.skip();
        if scan.0.is_empty() {
            break;
        }
        let op = scan.value()?;
        if let Some(recorder) = layout.as_mut() {
            recorder.apply(op, operands, active)?;
            operands.rotate_left(1);
            operands[5] = op;
        }
        match op {
            b"BI" => return None,
            b"BT" => {
                active = true;
                newline(out, &mut line)
            }
            b"ET" => {
                active = false;
                newline(out, &mut line)
            }
            b"Tf" if active => wide = before == b"/F4",
            b"Tm" | b"T*" if active => newline(out, &mut line),
            b"Td" | b"TD" if active => {
                if std::str::from_utf8(prev).ok()?.parse::<f32>().ok()? != 0.0 {
                    newline(out, &mut line)
                }
            }
            b"Tj" | b"'" | b"\"" if active => {
                if op != b"Tj" {
                    newline(out, &mut line)
                }
                show(prev, wide, out, layout.as_deref_mut())?
            }
            b"TJ" if active => {
                let mut parts = Tokens(prev);
                parts.expect(b"[")?;
                loop {
                    let part = parts.token()?;
                    if part == b"]" {
                        break;
                    }
                    if matches!(part.first(), Some(b'(' | b'<')) {
                        show(part, wide, out, layout.as_deref_mut())?
                    } else {
                        let adjustment = number(part)?;
                        if let Some(recorder) = layout.as_mut() {
                            recorder.kern(adjustment)
                        }
                        if adjustment < -180.0 && out.len() > line && !out.ends_with(b" ") {
                            out.push(b' ')
                        }
                    }
                    if out.len() >= MAX_TEXT {
                        return None;
                    }
                }
            }
            _ => {}
        }
        if out.len() >= MAX_TEXT {
            return None;
        }
        before = prev;
        prev = op;
    }
    (!active).then_some(())
}
thread_local! {static READER:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};}
#[no_mangle]
pub extern "C" fn reserve_file(n: usize) -> *mut u8 {
    if n == 0 || n > MAX_BYTES {
        return std::ptr::null_mut();
    }
    READER.with(|state| {
        let mut bytes = state.borrow_mut();
        bytes.resize(n, 0);
        bytes.as_mut_ptr()
    })
}
#[cfg(not(pocket_artwork))]
#[no_mangle]
pub extern "C" fn inflate_raw(capacity: usize) -> usize {
    if capacity == 0 || capacity > MAX_BYTES {
        return 0;
    }
    READER.with(|state| {
        let mut bytes = state.borrow_mut();
        *bytes = super::pdf_flate::raw(&bytes, capacity).unwrap_or_default();
        bytes.len()
    })
}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn extract_text() -> usize {
    READER.with(|state| {
        let mut bytes = state.borrow_mut();
        *bytes = extract(&bytes).unwrap_or_default();
        bytes.len()
    })
}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn extract_positions() -> usize {
    READER.with(|state| {
        let mut bytes = state.borrow_mut();
        *bytes = extract_document(&bytes, true).unwrap_or_default();
        bytes.len()
    })
}
#[cfg(any(pocket_artwork, test))]
#[no_mangle]
pub extern "C" fn vector_svg() -> usize {
    READER.with(|state| {
        let mut bytes = state.borrow_mut();
        *bytes = art::vector(&bytes).unwrap_or_default();
        bytes.len()
    })
}
#[no_mangle]
pub extern "C" fn extracted_bytes() -> *const u8 {
    READER.with(|state| state.borrow().as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Pdf;
    use std::fmt::Write;
    fn sample(pages: &str, stream: &str, filter: &str, trailer: &str) -> Vec<u8> {
        let mut doc = String::from("%PDF-1.3\n");
        let mut index = String::from("xref\n0 6\n0000000000 65535 f \n");
        for (i, value) in [
            "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
            format!("<< /Kids [{pages}] /Type /Pages >>"),
            "<< /Type /Page /Parent 2 0 R /Contents [4 0 R] >>".to_string(),
            format!(
                "<< /Length {} {filter} >>\nstream\n{stream}\nendstream",
                stream.len()
            ),
            "<< /Type /Page /Parent 2 0 R >>".to_string(),
        ]
        .iter()
        .enumerate()
        {
            writeln!(index, "{:010} 00000 n ", doc.len()).unwrap();
            writeln!(doc, "{} 0 obj\n{value}\nendobj", i + 1).unwrap();
        }
        let offset = doc.len();
        write!(
            doc,
            "{index}trailer\n<< /Root 1 0 R /Size 6 {trailer} >>\nstartxref\n{offset}\n%%EOF\n"
        )
        .unwrap();
        doc.into_bytes()
    }
    #[test]
    fn escaped_ansi_utf16_arrays_and_page_order() {
        let stream = r"BT /SomeFont 12 Tf 1 0 0 1 100 900 Tm (ACME \(store\) \20025) Tj T* [(Net) -240 (23.) 20 (45)] TJ <FEFF51658D26> ' ET";
        let doc = sample("5 0 R 3 0 R", stream, "", "");
        assert_eq!(
            extract(&doc).unwrap(),
            "\0ACME (store) €25\nNet 23.45\n入账\0".as_bytes()
        );
    }
    #[test]
    fn reject_protected_cyclic_external_and_truncated() {
        let content = "BT (Hello) Tj ET";
        for (pages, filter, trailer) in [
            ("3 0 R", "", "/Encrypt 42 0 R"),
            ("3 0 R", "", "/Prev 10"),
            ("3 0 R", "", "/En#63rypt 42 0 R"),
            ("2 0 R", "", ""),
            ("3 0 R 3 0 R", "", ""),
            ("8 0 R", "", ""),
            ("3 0 R", "/Filter /Unknown", ""),
            ("3 0 R", "/F (external.pdf)", ""),
        ] {
            assert!(extract(&sample(pages, content, filter, trailer)).is_none());
        }
        let bytes = sample("3 0 R", content, "", "");
        assert!(extract(&bytes[..bytes.len() - 20]).is_none());
        assert!(reserve_file(MAX_BYTES + 1).is_null());
        for i in 0..bytes.len() {
            let mut changed = bytes.clone();
            changed[i] = 0;
            let _ = extract(&changed);
        }
    }
    #[test]
    fn ascii85_limit_and_syntax() {
        assert_eq!(
            ascii85(b"87cURD_*#TDfTZ)+T~>", 16).as_deref(),
            Some(&b"Hello, world!"[..])
        );
        assert_eq!(ascii85(b"zz~>", 7), None);
        assert_eq!(ascii85(b"!~>", 1024), None);
        assert_eq!(ascii85(b"uuuuu~>", 1024), None);
    }
    #[test]
    fn round_trip_writer() {
        let mut pdf = Pdf {
            width: 320.0,
            height: 640.0,
            ..Default::default()
        };
        pdf.page();
        pdf.input = "Total 8.20 元".as_bytes().to_vec();
        pdf.text([20., 20., 200., 32.], 14., 1, 0);
        pdf.page();
        pdf.input = b"Second page".to_vec();
        pdf.text([20., 20., 200., 32.], 14., 1, 0);
        pdf.finish();
        assert_eq!(
            extract(&pdf.output).unwrap(),
            "Total 8.20 元\0Second page\0".as_bytes()
        );
    }
}
