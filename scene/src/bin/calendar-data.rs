//! Build a smaller ICU data package for apps opting into calendar-only data.
//! Read SwiftWasm's relocatable data object, leaving the SDK itself untouched.
//! Unknown layouts must fall back to the full package, never a partial result.
#[path = "../../wasm.rs"]
mod wasm;

use std::{env, fs, process::ExitCode};
use wasm::Cursor;

fn data_segment(bytes: &[u8]) -> Option<&[u8]> {
    let mut file = Cursor(bytes);
    if file.take(8)? != b"\0asm\x01\0\0\0" {
        return None;
    }
    loop {
        let kind = file.byte()?;
        let mut section = Cursor(file.block()?);
        if kind == 11 {
            // One active linear-memory segment at offset 0 in the ICU .o.
            if section.take(5)? != b"\x01\0\x41\0\x0b" {
                return None;
            }
            let bytes = section.block()?;
            return section.0.is_empty().then_some(bytes);
        }
    }
}

fn integer(bytes: &[u8], at: usize) -> Option<usize> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?) as usize)
}

fn needed(path: &str) -> bool {
    (!path.contains('/') && path.ends_with(".res"))
        || path.starts_with("zone/")
        // ICU's date parser constructs a number formatter even for a
        // numeric date. It needs the root currency table and its pool.
        || matches!(path,"curr/root.res"|"curr/pool.res")
        || path.ends_with(".nrm")
        || path.ends_with(".icu")
}

fn filter(data: &[u8]) -> Option<Vec<u8>> {
    // Little-endian ICU common package with an offset table. Preserve the
    // header and copyright, resource order, pool references and alignment.
    if data.len() > 128 << 20
        || data.get(2..4)? != b"\xda\x27"
        || data.get(8..11)? != [0, 0, 2]
        || data.get(12..17)? != b"CmnD\x01"
    {
        return None;
    }
    let base = u16::from_le_bytes(data[..2].try_into().ok()?) as usize;
    if base < 24 || base % 16 != 0 {
        return None;
    }
    let table = data.get(base..)?;
    let count = integer(table, 0)?;
    if !(1..=65535).contains(&count) {
        return None;
    }
    let first = integer(table, 8)?;
    let mut items = Vec::new();
    let mut zones = false;
    let mut previous = "";
    for i in 0..count {
        let key = integer(table, 4 + 8 * i)?;
        let start = integer(table, 8 + 8 * i)?;
        let end = if i + 1 == count {
            table.len()
        } else {
            integer(table, 16 + 8 * i)?
        };
        if key < 4 + 8 * count || start % 16 != 0 || end <= start || end % 16 != 0 {
            return None;
        }
        let name = table
            .get(key..first.min(key + 512))?
            .split_inclusive(|&b| b == 0)
            .next()?;
        let path = std::str::from_utf8(name)
            .ok()?
            .strip_suffix('\0')?
            .strip_prefix("icudt76l/")?;
        if previous >= path {
            return None;
        }
        previous = path;
        let bytes = table.get(start..end)?;
        if path == "zoneinfo64.res" {
            zones = true;
        }
        if needed(path) {
            items.push((name, bytes));
        }
    }
    if !zones {
        return None;
    }
    let mut result = data[..base].to_vec();
    result.extend_from_slice(&(items.len() as u32).to_le_bytes());
    result.resize(result.len() + items.len() * 8, 0);
    for (i, (name, _)) in items.iter().enumerate() {
        let offset = (result.len() - base) as u32;
        let at = base + 4 + 8 * i;
        result[at..at + 4].copy_from_slice(&offset.to_le_bytes());
        result.extend_from_slice(name);
    }
    result.resize(result.len().next_multiple_of(16), 0xaa);
    for (i, (_, bytes)) in items.iter().enumerate() {
        let offset = (result.len() - base) as u32;
        let at = base + 8 + 8 * i;
        result[at..at + 4].copy_from_slice(&offset.to_le_bytes());
        result.extend_from_slice(bytes);
    }
    Some(result)
}

fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().collect();
    if args.len() == 3 {
        if let Some(data) = fs::read(&args[1])
            .ok()
            .and_then(|obj| filter(data_segment(&obj)?))
        {
            if fs::write(&args[2], data).is_ok() {
                return ExitCode::SUCCESS;
            }
        }
    }
    ExitCode::FAILURE
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_truncated_or_unexpected_sections() {
        assert_eq!(
            data_segment(b"\0asm\x01\0\0\0\x0b\x09\x01\0\x41\0\x0b\x03abc"),
            Some(&b"abc"[..])
        );
        assert!(data_segment(b"\0asm\x01\0\0\0\x0b\xff\xff\xff\xff\x7f").is_none());
        assert!(filter(&[0; 128]).is_none());
    }
    #[test]
    fn retain_zone_and_calendar_resources_only() {
        assert!(needed("zoneinfo64.res"));
        assert!(needed("zone/zh_Hant.res"));
        assert!(needed("ar.res"));
        assert!(needed("curr/root.res"));
        assert!(needed("curr/pool.res"));
        assert!(!needed("coll/fr.res"));
        assert!(!needed("curr/zh.res"));
        assert!(!needed("brkitr/word.brk"));
    }
}
