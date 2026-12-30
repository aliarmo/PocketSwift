//! Bloom stores four slider ticks in a PNG tEXt chunk immediately after IHDR.
//! Read just that prefix. No pixel data, EXIF, decompression or attacker-sized
//! allocations. The UI separately validates the ticks against the controls.
use std::cell::RefCell;

const PREFIX: usize = 128;
const HEADER: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";
const KEY: &[u8] = b"tEXtPocketSwift Bloom\0";
const CODE_MAX: usize = 18;
const AFTER_IHDR: usize = 33;
thread_local! {
    static BUFFER: RefCell<[u8; PREFIX]> = const {RefCell::new([0; PREFIX])};
}

// PNG's checksum covers the chunk type and payload, excluding its length.
fn crc(bytes: &[u8]) -> [u8; 4] {
    let mut state = !0_u32;
    for &b in bytes {
        state ^= u32::from(b);
        for _ in 0..8 {
            state = (state >> 1) ^ (0xedb8_8320 & 0u32.wrapping_sub(state & 1));
        }
    }
    (!state).to_be_bytes()
}

fn valid(code: &[u8]) -> bool {
    let Some(rest) = code.strip_prefix(b"B1-") else {
        return false;
    };
    let mut fields = rest.split(|&b| b == b'-');
    for _ in 0..4 {
        let Some(field) = fields.next() else {
            return false;
        };
        if !(1..=3).contains(&field.len())
            || !field
                .iter()
                .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
        {
            return false;
        }
    }
    fields.next().is_none()
}

fn read_prefix(bytes: &[u8]) -> Option<&[u8]> {
    if !bytes.starts_with(HEADER) || crc(bytes.get(12..29)?) != bytes.get(29..AFTER_IHDR)? {
        return None;
    }
    let chunk = bytes.get(AFTER_IHDR..)?;
    let size = u32::from_be_bytes(chunk.get(..4)?.try_into().ok()?) as usize;
    if size > KEY.len() - 4 + CODE_MAX {
        return None;
    }
    let body = chunk.get(4..8 + size)?;
    let code = body.strip_prefix(KEY)?;
    (valid(code) && crc(body) == chunk.get(8 + size..12 + size)?).then_some(code)
}

#[no_mangle]
pub extern "C" fn artwork_buffer() -> *mut u8 {
    BUFFER.with_borrow_mut(|buf| buf.as_mut_ptr())
}

#[no_mangle]
pub extern "C" fn artwork_write(len: usize) -> usize {
    BUFFER.with_borrow_mut(|buf| {
        if len > CODE_MAX || !valid(&buf[..len]) {
            return 0;
        }
        let end = 4 + KEY.len() + len;
        buf.copy_within(0..len, 4 + KEY.len());
        buf[..4].copy_from_slice(&((end - 8) as u32).to_be_bytes());
        buf[4..4 + KEY.len()].copy_from_slice(KEY);
        let checksum = crc(&buf[4..end]);
        buf[end..end + 4].copy_from_slice(&checksum);
        end + 4
    })
}

#[no_mangle]
pub extern "C" fn artwork_read(len: usize) -> usize {
    BUFFER.with_borrow_mut(|buf| {
        let Some(code) = buf.get(..len).and_then(read_prefix) else {
            return 0;
        };
        let count = code.len();
        let start = AFTER_IHDR + 4 + KEY.len();
        buf.copy_within(start..start + count, 0);
        count
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_original_prefix_only() {
        let mut png = HEADER.to_vec();
        png.extend_from_slice(&[
            0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89,
        ]);
        let code = b"B1-4-35-Q-0";
        BUFFER.with_borrow_mut(|buf| buf[..code.len()].copy_from_slice(code));
        let n = artwork_write(code.len());
        assert!(n > 0);
        BUFFER.with_borrow(|buf| png.extend_from_slice(&buf[..n]));
        assert_eq!(read_prefix(&png), Some(&code[..]));
        for i in 0..png.len() {
            assert!(read_prefix(&png[..i]).is_none());
            png[i] ^= 1;
            assert!(read_prefix(&png).is_none());
            png[i] ^= 1;
        }
        BUFFER.with_borrow_mut(|buf| buf[..png.len()].copy_from_slice(&png));
        assert_eq!(artwork_read(png.len()), code.len());
        BUFFER.with_borrow(|buf| assert_eq!(&buf[..code.len()], code));
    }

    #[test]
    fn reject_invalid_and_oversized_codes() {
        for code in [
            b"B1-1-0".as_slice(),
            b"B1-1-2-3-4-5",
            b"B1-0-\0-A-1",
            b"B1-1-2-\x80-3",
            b"B1-1----3",
        ] {
            assert!(!valid(code));
        }
        assert_eq!(artwork_write(usize::MAX), 0);
        assert_eq!(artwork_read(usize::MAX), 0);
    }
}
