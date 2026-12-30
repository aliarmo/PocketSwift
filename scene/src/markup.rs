//! A bounded Markdown scanner for the attributed-text bridge. Pass ranges
//! into the original UTF-8 buffer, never HTML, decoded objects or filenames.
use std::cell::RefCell;

const MAX_BYTES: usize = 2 * 1024 * 1024;
const RECORD: usize = 7;
const MAX_RUNS: usize = 8192;
const IMAGE: u32 = 64;
const CODE_BLOCK: u32 = 7;
const QUOTE: u32 = 8;
const BULLET: u32 = 9;
const NUMBERED: u32 = 10;
type Result<T> = std::result::Result<T, ()>;

struct Scanner<'s> {
    base: usize,
    words: &'s mut Vec<u32>,
    fuel: usize,
    block: u32,
    id: u32,
}

impl Scanner<'_> {
    fn run(&mut self, text: &str, style: u32, url: Option<&str>) -> Result<()> {
        if text.is_empty() && style & IMAGE == 0 {
            return Ok(());
        }
        if self.words.len() >= MAX_RUNS * RECORD {
            return Err(());
        }
        let at = if text.is_empty() {
            0
        } else {
            text.as_ptr() as usize - self.base
        };
        let (dest, n) = url.map_or((0, 0), |v| (v.as_ptr() as usize - self.base, v.len()));
        self.words.extend_from_slice(&[
            at as u32,
            text.len() as u32,
            style,
            self.block,
            self.id,
            dest as u32,
            n as u32,
        ]);
        Ok(())
    }
    // Repeated unclosed delimiters must not make parsing quadratic. On
    // exhaustion preserve the rest of the paragraph as literal text.
    fn closing(&mut self, tail: &str, needle: &str) -> Option<usize> {
        if self.fuel == 0 {
            return None;
        }
        let offset = tail.find(needle);
        self.fuel = self
            .fuel
            .saturating_sub(offset.unwrap_or(tail.len()) + needle.len());
        offset
    }
    fn inline(&mut self, line: &str, style: u32, link: Option<&str>, level: u8) -> Result<()> {
        if level >= 6 || style & 4 != 0 {
            return self.run(line, style, link);
        }
        let mut pos = 0;
        let mut plain = 0;
        let bytes = line.as_bytes();
        while pos < line.len() && self.fuel > 0 {
            let ch = bytes[pos];
            if !matches!(ch, b'_' | b'*' | b'~' | b'`' | b'[' | b'!' | b'\\') {
                pos += 1;
                continue;
            }
            let rest = &line[pos..];
            if ch == b'\\' && bytes.get(pos + 1).is_some_and(u8::is_ascii_punctuation) {
                self.run(&line[plain..pos], style, link)?;
                plain = pos + 1;
                pos += 2;
                continue;
            }
            let img = rest.starts_with("![");
            if (ch == b'[' || img) && link.is_none() {
                let inside = &rest[if img { 2 } else { 1 }..];
                if let Some(k) = self.closing(inside, "](") {
                    let target = &inside[k + 2..];
                    if let Some(end) = self.closing(target, ")") {
                        let uri = target[..end].trim();
                        if !uri.is_empty() {
                            self.run(&line[plain..pos], style, link)?;
                            if img {
                                self.run(&inside[..k], style | IMAGE, Some(uri))?
                            } else {
                                self.inline(&inside[..k], style, Some(uri), level + 1)?
                            }
                            pos = line.len() - (target.len() - end - 1);
                            plain = pos;
                            continue;
                        }
                    }
                }
            }
            if ch == b'_' && pos > 0 && bytes[pos - 1].is_ascii_alphanumeric() {
                pos += 1;
                continue;
            }
            let (mark, flags) = match ch {
                b'`' => ("`", 4),
                b'*' if rest.starts_with("***") => ("***", 3),
                b'*' if rest.starts_with("**") => ("**", 2),
                b'_' if rest.starts_with("__") => ("__", 2),
                b'~' if rest.starts_with("~~") => ("~~", 32),
                b'*' => ("*", 1),
                b'_' => ("_", 1),
                _ => {
                    pos += 1;
                    continue;
                }
            };
            let inside = &rest[mark.len()..];
            if let Some(k) = self.closing(inside, mark) {
                if k > 0 && (flags == 4 || !inside[..k].trim().is_empty()) {
                    self.run(&line[plain..pos], style, link)?;
                    self.inline(&inside[..k], style | flags, link, level + 1)?;
                    pos += k + 2 * mark.len();
                    plain = pos;
                    continue;
                }
            }
            pos += mark.len();
        }
        self.run(&line[plain..], style, link)
    }
    fn process(&mut self, source: &str, blocks: bool) -> Result<()> {
        if !blocks {
            return self.inline(source, 0, None, 0);
        }
        let mut fence = None;
        for raw in source.lines() {
            let line = raw.trim_start();
            if let Some(mark) = fence {
                if line.starts_with(mark) {
                    fence = None;
                    continue;
                }
                self.id += 1;
                self.block = CODE_BLOCK;
                self.run(raw, 4, None)?;
                continue;
            }
            if line.starts_with("```") || line.starts_with("~~~") {
                fence = Some(&line[..3]);
                continue;
            }
            if line.is_empty() {
                continue;
            }
            let hashes = line.bytes().take_while(|b| *b == b'#').count();
            let digits = line.bytes().take_while(u8::is_ascii_digit).count();
            let (block, content) = if (1..=6).contains(&hashes) && line[hashes..].starts_with(' ') {
                (hashes as u32, line[hashes..].trim_start())
            } else if let Some(s) = line.strip_prefix('>') {
                (QUOTE, s.trim_start())
            } else if ["- ", "* ", "+ "].iter().any(|m| line.starts_with(m)) {
                (BULLET, &line[2..])
            } else if (1..=9).contains(&digits)
                && (line[digits..].starts_with(". ") || line[digits..].starts_with(") "))
            {
                (NUMBERED, &line[digits + 2..])
            } else {
                (0, line)
            };
            self.block = block;
            self.id += 1;
            self.inline(content, 0, None, 0)?;
        }
        Ok(())
    }
}
fn scan(input: &[u8], blocks: bool, words: &mut Vec<u32>) -> Result<()> {
    words.clear();
    if input.len() > MAX_BYTES {
        return Err(());
    }
    let text = std::str::from_utf8(input).map_err(|_| ())?;
    Scanner {
        base: text.as_ptr() as usize,
        words,
        fuel: input.len() * 8 + 32,
        block: 0,
        id: 0,
    }
    .process(text, blocks)
}
thread_local! {
    static BUFFERS: RefCell<(Vec<u8>,Vec<u32>)>=const{RefCell::new((Vec::new(),Vec::new()))};
}
#[no_mangle]
pub extern "C" fn markup_reserve(len: usize) -> *mut u8 {
    if len > MAX_BYTES {
        return std::ptr::null_mut();
    }
    BUFFERS.with(|slot| {
        let mut b = slot.borrow_mut();
        b.0.resize(len, 0);
        b.0.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn markup_parse(blocks: bool) -> i32 {
    BUFFERS.with(|slot| {
        let mut b = slot.borrow_mut();
        let (input, words) = &mut *b;
        if scan(input, blocks, words).is_err() {
            -1
        } else {
            words.len() as i32
        }
    })
}
#[no_mangle]
pub extern "C" fn markup_runs() -> *const u32 {
    BUFFERS.with(|slot| slot.borrow().1.as_ptr())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ranges_stay_in_the_original_unicode_source() {
        let text="# 🌧 Rain\n\n- [**云**](https://example.test)\n> ~~late~~\n```\n*raw*\n```\n![alt](image)";
        let mut words = vec![];
        scan(text.as_bytes(), true, &mut words).unwrap();
        let spans: Vec<_> = words
            .chunks_exact(RECORD)
            .map(|r| {
                let span = |i: usize| &text[r[i] as usize..(r[i] + r[i + 1]) as usize];
                (span(0), r[2], r[3], span(5))
            })
            .collect();
        assert_eq!(
            spans,
            vec![
                ("🌧 Rain", 0, 1, ""),
                ("云", 2, BULLET, "https://example.test"),
                ("late", 32, QUOTE, ""),
                ("*raw*", 4, CODE_BLOCK, ""),
                ("alt", IMAGE, 0, "image")
            ]
        );
    }
    #[test]
    fn limits_and_unclosed_markup() {
        let mut words = vec![];
        assert!(scan(&[255], true, &mut words).is_err());
        assert!(scan("a\n".repeat(MAX_RUNS + 1).as_bytes(), true, &mut words).is_err());
        let text = "[".repeat(39000);
        scan(text.as_bytes(), false, &mut words).unwrap();
        assert_eq!(words.len(), RECORD);
        assert_eq!(words[1], text.len() as u32)
    }
}
