//! Static preview metadata for Swift/WASI packages. Inspect a bounded prefix
//! through the export section only. Do not compile or instantiate the payload
//! just to show counts, and do not mistake a header for a validated module.
use std::{cell::RefCell, collections::BTreeSet};

const MAX_PREFIX: usize = 4 * 1024 * 1024;
thread_local! {
    static PREFIX: RefCell<Vec<u8>> = const {RefCell::new(Vec::new())};
    static COUNTS: RefCell<[u32;4]> = const {RefCell::new([0;4])};
}

#[path = "../wasm.rs"]
mod wasm;
use wasm::Cursor;

impl Cursor<'_> {
    fn limits(&mut self) -> Option<()> {
        let flags = self.number()?;
        if flags > 3 {
            return None;
        }
        self.number()?;
        if flags & 1 != 0 {
            self.number()?;
        }
        Some(())
    }
    fn descriptor(&mut self) -> Option<()> {
        match self.byte()? {
            0 => {
                self.number()?;
            }
            1 => {
                self.byte()?;
                self.limits()?;
            }
            2 => self.limits()?,
            3 => {
                self.take(2)?;
            }
            4 => {
                self.byte()?;
                self.number()?;
            }
            _ => return None,
        }
        Some(())
    }
}

// Result is [imports, namespaces, exports, known entry point flags].
fn probe(bytes: &[u8]) -> Option<[u32; 4]> {
    let mut file = Cursor(bytes);
    if file.take(8)? != b"\0asm\x01\0\0\0" {
        return None;
    }
    let mut imports = 0;
    let mut namespaces = BTreeSet::new();
    loop {
        let id = file.byte()?;
        let mut section = Cursor(file.block()?);
        match id {
            2 => {
                imports = section.number()?;
                if imports > 65536 {
                    return None;
                }
                for _ in 0..imports {
                    namespaces.insert(section.block()?);
                    section.block()?;
                    section.descriptor()?;
                }
                if !section.0.is_empty() {
                    return None;
                }
            }
            7 => {
                let exports = section.number()?;
                if exports > 65536 {
                    return None;
                }
                let mut flags = 0;
                for _ in 0..exports {
                    let name = section.block()?;
                    if section.byte()? == 0 {
                        flags |= match name {
                            b"boot" => 1,
                            b"scene_ptr" => 2,
                            b"app_launch" => 4,
                            b"app_render" => 8,
                            _ => 0,
                        };
                    }
                    section.number()?;
                }
                if !section.0.is_empty() {
                    return None;
                }
                return Some([imports, namespaces.len() as u32, exports, flags]);
            }
            10 | 11 => return None,
            _ => {}
        }
    }
}

#[no_mangle]
pub extern "C" fn package_buffer(n: usize) -> *mut u8 {
    if n > MAX_PREFIX {
        return std::ptr::null_mut();
    }
    PREFIX.with_borrow_mut(|buffer| {
        buffer.resize(n, 0);
        buffer.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn package_header() -> *const u32 {
    PREFIX.with_borrow(|buffer| match probe(buffer) {
        Some(stats) => COUNTS.with_borrow_mut(|out| {
            *out = stats;
            out.as_ptr()
        }),
        None => std::ptr::null(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_reads_through_exports() {
        let mut bytes = b"\0asm\x01\0\0\0".to_vec();
        bytes.extend_from_slice(&[2, 13, 2, 1, 97, 1, 98, 0, 0, 1, 97, 1, 99, 0, 1]);
        bytes.extend_from_slice(&[7, 8, 1, 4, 98, 111, 111, 116, 0, 0]);
        for i in 0..bytes.len() {
            assert_eq!(probe(&bytes[..i]), None);
        }
        bytes.extend_from_slice(&[10, 255, 255]);
        assert_eq!(probe(&bytes), Some([2, 1, 1, 1]));
    }
    #[test]
    fn rejects_invalid_prefix_and_oversized_fields() {
        assert!(package_buffer(MAX_PREFIX + 1).is_null());
        assert!(probe(&[0; 50]).is_none());
        assert!(Cursor(&[255; 8]).number().is_none());
        assert!(Cursor(&[128, 128, 128, 128, 16]).number().is_none());
        assert!(probe(b"\0asm\x01\0\0\0\x02\x02\x01\x7f").is_none());
    }
}
