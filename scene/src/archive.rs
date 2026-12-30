//! Directory-first reader for bounded, single-disk source ZIPs. The host reads
//! Blob slices, never constructs paths on disk and chooses the iOS target before
//! asking us to decompress any code or artwork. No upstream executable runs.
use std::{cell::RefCell, mem};

#[allow(dead_code)]
mod pdf_flate;

const MIB: usize = 1024 * 1024;
const MAX_INPUT: usize = 64 * MIB;
const MAX_DIRECTORY: usize = 8 * MIB;
const MAX_ENTRIES: usize = 30_000;

fn u16_at(buf: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(buf.get(at..at.checked_add(2)?)?.try_into().ok()?))
}
fn u32_at(buf: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(buf.get(at..at.checked_add(4)?)?.try_into().ok()?))
}

#[derive(Default, Clone, Copy, Debug, PartialEq)]
struct Directory {
    offset: usize,
    size: usize,
    count: usize,
}
fn directory(tail: &[u8], total: usize) -> Option<Directory> {
    if tail.len() > 65535 + 22 || tail.len() > total || total > 256 * MIB { return None; }
    for at in (0..=tail.len().checked_sub(22)?).rev() {
        if tail[at] != 0x50 || u32_at(tail, at)? != 0x06054b50 { continue; }
        let end = &tail[at..];
        if end.len() != 22 + u16_at(end, 20)? as usize { continue; }
        let count = u16_at(end, 10)? as usize;
        let size = u32_at(end, 12)? as usize;
        let offset = u32_at(end, 16)? as usize;
        if u32_at(end, 4)? != 0 || count != u16_at(end, 8)? as usize
            || count > MAX_ENTRIES || size > MAX_DIRECTORY || size < 46 * count
            || offset.checked_add(size)? != total - end.len()
        { continue; }
        return Some(Directory { offset, size, count });
    }
    None
}

// Fixed-width central records shared with web/archive.js. Name offsets point
// into the original directory. Local headers may use different extra fields.
#[repr(C)]
#[derive(Default, Clone, Copy, Debug)]
struct Entry {
    name: u32,
    name_len: u32,
    offset: u32,
    compressed: u32,
    original: u32,
    checksum: u32,
    method: u32,
    flags: u32,
}
const _: () = assert!(mem::size_of::<Entry>() == 32);
fn index(bytes: &[u8], dir: Directory) -> Option<Vec<Entry>> {
    if bytes.len() != dir.size { return None; }
    let mut out = Vec::with_capacity(dir.count);
    let mut pos = 0;
    for _ in 0..dir.count {
        let header = bytes.get(pos..)?;
        if u32_at(header, 0)? != 0x02014b50 || u16_at(header, 34)? != 0 { return None; }
        let entry = Entry {
            name: (pos+46) as u32,
            name_len: u16_at(header, 28)? as u32,
            offset: u32_at(header, 42)?,
            compressed: u32_at(header, 20)?,
            original: u32_at(header, 24)?,
            checksum: u32_at(header, 16)?,
            method: u16_at(header, 10)? as u32,
            flags: u16_at(header, 8)? as u32,
        };
        let min_end = u64::from(entry.offset) + 30 + u64::from(entry.name_len) + u64::from(entry.compressed);
        if entry.name_len == 0 || min_end > dir.offset as u64 || entry.original == u32::MAX {
            return None;
        }
        pos += 46 + entry.name_len as usize + u16_at(header, 30)? as usize + u16_at(header, 32)? as usize;
        if pos > bytes.len() { return None; }
        out.push(entry);
    }
    (pos == bytes.len()).then_some(out)
}

const fn crc_table() -> [u32;256] {
    let mut table = [0;256];
    let mut i = 0;
    while i < 256 {
        let mut v = i as u32;
        let mut j = 0;
        while j < 8 {
            v = (v >> 1) ^ (if v & 1 == 0 { 0 } else { 0xedb88320 });
            j += 1;
        }
        table[i] = v;
        i += 1;
    }
    table
}
const CRC: [u32;256] = crc_table();
fn crc32(bytes: &[u8]) -> u32 {
    let mut crc = !0u32;
    for &b in bytes { crc = CRC[(crc as u8 ^ b) as usize] ^ (crc >> 8); }
    !crc
}

#[derive(Default)]
struct Reader {
    dir: Directory,
    names: Vec<u8>,
    entries: Vec<Entry>,
    input: Vec<u8>,
    output: Vec<u8>,
}
impl Reader {
    fn open(&mut self) -> Option<usize> {
        self.entries = index(&self.input, self.dir)?;
        self.names = mem::take(&mut self.input);
        Some(self.entries.as_ptr() as usize)
    }
    fn read(&mut self, i: usize, base: usize) -> Option<i32> {
        let e = *self.entries.get(i)?;
        if e.original as usize > MAX_INPUT || e.compressed as usize > MAX_INPUT || e.flags & 0x41 != 0 { return None; }
        let relative = (e.offset as usize).checked_sub(base)?;
        let header = self.input.get(relative..)?;
        if u32_at(header, 0)? != 0x04034b50 || u16_at(header, 6)? as u32 != e.flags
            || u16_at(header, 8)? as u32 != e.method || u16_at(header, 26)? as u32 != e.name_len
        { return None; }
        let name = e.name as usize;
        let n = e.name_len as usize;
        if header.get(30..30+n)? != self.names.get(name..name+n)? { return None; }
        let start = 30 + n + u16_at(header, 28)? as usize;
        let end = start + e.compressed as usize;
        if (e.offset as usize).checked_add(end)? > self.dir.offset { return None; }
        // Negative means the local extra field extended beyond the first
        // range. Ask for exactly the required span, never the entire archive.
        if end > header.len() { return Some(-(end as i32)); }
        if e.flags & 8 == 0 && (u32_at(header, 14)? != e.checksum
            || u32_at(header, 18)? != e.compressed || u32_at(header, 22)? != e.original)
        { return None; }
        let data = header.get(start..end)?;
        let plain = match e.method {
            0 => data,
            8 => {
                self.output = pdf_flate::blocks(data, e.original as usize, false)?;
                &self.output
            }
            _ => return None,
        };
        if plain.len() != e.original as usize || crc32(plain) != e.checksum { return None; }
        Some(plain.as_ptr() as i32)
    }
}

// The host creates one instance per archive. All views expire before a new
// write or allocation, and no mutable pointers cross an async boundary.
thread_local! { static READER: RefCell<Reader> = RefCell::new(Reader::default()); }
#[no_mangle]
pub extern "C" fn prepare(n: usize) -> usize {
    if n > MAX_INPUT + 131_100 { return 0; }
    READER.with_borrow_mut(|r| {
        r.input.resize(n, 0);
        r.input.as_mut_ptr() as usize
    })
}
#[no_mangle]
pub extern "C" fn locate(total: usize) -> i32 {
    READER.with_borrow_mut(|r| {
        let Some(dir) = directory(&r.input,total) else { return -1; };
        r.dir = dir;
        dir.offset as i32
    })
}
#[no_mangle]
pub extern "C" fn directory_size() -> usize { READER.with_borrow(|r| r.dir.size) }
#[no_mangle]
pub extern "C" fn entry_count() -> usize { READER.with_borrow(|r| r.dir.count) }
#[no_mangle]
pub extern "C" fn entries() -> usize { READER.with_borrow_mut(|r| r.open().unwrap_or_default()) }
#[no_mangle]
pub extern "C" fn extract(index: usize, base: usize) -> i32 {
    READER.with_borrow_mut(|r| r.read(index,base).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounds_and_comments() {
        let mut tail = [0u8;25];
        tail[..4].copy_from_slice(b"PK\x05\x06");
        tail[20] = 3;
        assert_eq!(directory(&tail,25),Some(Directory::default()));
        for n in 0..tail.len() { assert!(directory(&tail[..n],25).is_none()); }
        tail[4] = 1;
        assert!(directory(&tail,25).is_none());
        tail[4] = 0;
        tail[16..20].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(directory(&tail,25).is_none());
        assert!(index(&[], Directory{count:1,..Directory::default()}).is_none());
    }
    #[test]
    fn checksum_and_local_name() {
        assert_eq!(crc32(b"123456789"), 0xcbf43926);
        let mut r = Reader::default();
        r.dir.offset = 50;
        r.input.resize(41,0);
        r.input[..4].copy_from_slice(b"PK\x03\x04");
        r.input[6] = 8;
        r.input[26] = 2;
        r.input[30..].copy_from_slice(b"xx123456789");
        r.names = b"xx".to_vec();
        r.entries.push(Entry { flags:8, name_len:2, original:9, compressed:9, checksum:0xcbf43926, ..Entry::default() });
        assert!(r.read(0,0).is_some());
        r.input[30] = b'y';
        assert!(r.read(0,0).is_none());
        r.input[30] = b'x';
        r.input[40] = b'0';
        assert!(r.read(0,0).is_none());
        r.input[28] = 4;
        assert_eq!(r.read(0,0),Some(-45));
        assert!(r.read(0,1).is_none());
    }
}
