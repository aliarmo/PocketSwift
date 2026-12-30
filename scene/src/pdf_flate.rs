//! The PDF reader uses zlib-wrapped FlateDecode (RFC 1950). Compression's
//! buffer API uses bare DEFLATE blocks (RFC 1951) and a fixed output capacity.
//! Decode into a caller-bounded buffer. No filesystem, dictionary or callbacks.
struct Bits<'a> {
    rest: &'a [u8],
    pending: u32,
    available: u32,
}
impl Bits<'_> {
    fn get(&mut self, n: u32) -> Option<u32> {
        while self.available < n {
            let (&next, rest) = self.rest.split_first()?;
            self.pending |= (next as u32) << self.available;
            self.available += 8;
            self.rest = rest;
        }
        let value = self.pending & ((1 << n) - 1);
        self.pending >>= n;
        self.available -= n;
        Some(value)
    }
    fn align(&mut self) {
        self.available = 0;
        self.pending = 0;
    }
}

// Canonical Huffman codes are contiguous at each length. Each symbol is
// stored once, with no allocation driven by the maximum code value.
struct Codes {
    first: [usize; 16],
    count: [usize; 16],
    symbols: Vec<usize>,
}
impl Codes {
    fn new(lengths: &[u8]) -> Option<Self> {
        let mut count = [0; 16];
        for &length in lengths {
            if length > 0 {
                *count.get_mut(length as usize)? += 1;
            }
        }
        let mut first = [0; 16];
        let mut index = [0; 16];
        for n in 1..16 {
            first[n] = (first[n - 1] + count[n - 1]) << 1;
            if first[n] + count[n] > 1 << n {
                return None;
            }
            index[n] = index[n - 1] + count[n - 1];
        }
        let mut symbols = vec![0; lengths.len()];
        for (symbol, &length) in lengths.iter().enumerate() {
            if length != 0 {
                let slot = &mut index[length as usize];
                symbols[*slot] = symbol;
                *slot += 1;
            }
        }
        Some(Self {
            first,
            count,
            symbols,
        })
    }
    fn read(&self, bits: &mut Bits<'_>) -> Option<usize> {
        let (mut code, mut offset) = (0, 0);
        for n in 1..16 {
            code = code * 2 + bits.get(1)? as usize;
            let index = code.checked_sub(self.first[n])?;
            if index < self.count[n] {
                return self.symbols.get(offset + index).copied();
            }
            offset += self.count[n];
        }
        None
    }
}
fn dynamic(bits: &mut Bits<'_>) -> Option<(Codes, Codes)> {
    const ORDER: [usize; 19] = [
        16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
    ];
    let n = bits.get(5)? as usize + 257;
    let d = bits.get(5)? as usize + 1;
    if n > 286 {
        return None;
    }
    let mut alphabet = [0; 19];
    for &i in ORDER.iter().take(bits.get(4)? as usize + 4) {
        alphabet[i] = bits.get(3)? as u8;
    }
    let codes = Codes::new(&alphabet)?;
    let mut lens = Vec::with_capacity(n + d);
    while lens.len() < n + d {
        let (value, count) = match codes.read(bits)? {
            16 => (*lens.last()?, 3 + bits.get(2)?),
            17 => (0, 3 + bits.get(3)?),
            18 => (0, 11 + bits.get(7)?),
            value => (value as u8, 1),
        };
        let size = lens.len() + count as usize;
        if size > n + d {
            return None;
        }
        lens.resize(size, value);
    }
    if lens[256] == 0 {
        return None;
    }
    Some((Codes::new(&lens[..n])?, Codes::new(&lens[n..])?))
}

pub(super) fn inflate(bytes: &[u8], limit: usize) -> Option<Vec<u8>> {
    if bytes.len() < 8
        || bytes[0] & 15 != 8
        || bytes[0] >> 4 > 7
        || bytes[1] & 32 != 0
        || u16::from_be_bytes([bytes[0], bytes[1]]) % 31 != 0
    {
        return None;
    }
    let (data, checksum) = bytes.split_at(bytes.len() - 4);
    let out = blocks(&data[2..], limit, false)?;
    let (mut a, mut b) = (1u32, 0u32);
    for &byte in &out {
        a = (a + byte as u32) % 65521;
        b = (b + a) % 65521;
    }
    ((b << 16 | a).to_be_bytes() == checksum).then_some(out)
}

#[cfg(not(pocket_artwork))]
pub(super) fn raw(bytes: &[u8], limit: usize) -> Option<Vec<u8>> {
    blocks(bytes, limit, true)
}

pub(super) fn blocks(bytes: &[u8], limit: usize, prefix: bool) -> Option<Vec<u8>> {
    const LEN: [usize; 29] = [
        3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115,
        131, 163, 195, 227, 258,
    ];
    const DIST: [usize; 30] = [
        1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537,
        2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
    ];
    let mut bits = Bits {
        rest: bytes,
        pending: 0,
        available: 0,
    };
    let mut out = Vec::new();
    let mut fixed = None;
    for _ in 0..16384 {
        let last = bits.get(1)?;
        match bits.get(2)? {
            0 => {
                bits.align();
                let n = bits.get(16)? as usize;
                if n + bits.get(16)? as usize != 65535 {
                    return None;
                }
                if n > limit - out.len() {
                    if !prefix {
                        return None;
                    }
                    out.extend_from_slice(bits.rest.get(..limit - out.len())?);
                    return Some(out);
                }
                out.extend_from_slice(bits.rest.get(..n)?);
                bits.rest = &bits.rest[n..];
            }
            mode @ (1 | 2) => {
                let trees;
                let (literal, distance) = if mode == 1 {
                    if fixed.is_none() {
                        let mut lengths = [8; 288];
                        lengths[144..256].fill(9);
                        lengths[256..280].fill(7);
                        fixed = Some((Codes::new(&lengths)?, Codes::new(&[5; 32])?));
                    }
                    fixed.as_ref()?
                } else {
                    trees = dynamic(&mut bits)?;
                    &trees
                };
                loop {
                    match literal.read(&mut bits)? {
                        256 => break,
                        b @ 0..=255 => {
                            if out.len() == limit {
                                return prefix.then_some(out);
                            }
                            out.push(b as u8);
                        }
                        symbol => {
                            let code = symbol - 257;
                            let extra = if code == 28 {
                                0
                            } else {
                                (code / 4).saturating_sub(1)
                            };
                            let length = *LEN.get(code)? + bits.get(extra as u32)? as usize;
                            let code = distance.read(&mut bits)?;
                            let dist = *DIST.get(code)?
                                + bits.get((code / 2).saturating_sub(1) as u32)? as usize;
                            if dist > out.len() {
                                return None;
                            }
                            let take = length.min(limit - out.len());
                            for _ in 0..take {
                                out.push(out[out.len() - dist])
                            }
                            if take < length {
                                return prefix.then_some(out);
                            }
                        }
                    }
                }
            }
            _ => return None,
        }
        if last != 0 {
            return (prefix || bits.rest.is_empty()).then_some(out);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    #[cfg(not(pocket_artwork))]
    fn raw_data_and_partial_destinations() {
        let fixed = [203, 72, 205, 201, 201, 87, 40, 207, 47, 202, 73, 1, 0];
        let stored = [1, 5, 0, 250, 255, 104, 101, 108, 108, 111];
        for (stream, plain) in [
            (&fixed[..], &b"hello world"[..]),
            (&stored[..], &b"hello"[..]),
        ] {
            for cap in 0..=plain.len() + 1 {
                assert_eq!(super::raw(stream, cap).unwrap(), &plain[..cap.min(plain.len())]);
            }
            for end in 0..stream.len() {
                assert!(super::raw(&stream[..end], 80).is_none());
            }
            assert!(super::inflate(stream, 80).is_none());
        }
        assert!(super::raw(&[7, 0, 0], 80).is_none());
    }
    #[test]
    fn dynamic_fixed_and_stored() {
        let source: &[u8] = &[
            120, 218, 237, 199, 75, 9, 0, 32, 0, 5, 176, 187, 41, 172, 224, 47, 208, 211, 254, 29,
            4, 99, 200, 96, 151, 101, 159, 60, 181, 245, 49, 87, 137, 187, 187, 187, 187, 187, 187,
            187, 127, 247, 11, 143, 77, 155, 61,
        ];
        let expected = b"abcabcabc 12345\n".repeat(256);
        assert_eq!(inflate(source, expected.len()).unwrap(), expected);
        assert_eq!(inflate(source, expected.len() - 1), None);
        for end in 0..source.len() {
            assert!(inflate(&source[..end], 8192).is_none());
        }
        let mut corrupt = source.to_vec();
        *corrupt.last_mut().unwrap() ^= 1;
        assert_eq!(inflate(&corrupt, 8192), None);
        let source: &[u8] = &[
            120, 156, 203, 72, 205, 201, 201, 87, 40, 207, 47, 202, 73, 1, 0, 26, 11, 4, 93,
        ];
        let expected = b"hello world".to_vec();
        assert_eq!(inflate(source, expected.len()).unwrap(), expected);
        assert_eq!(inflate(source, expected.len() - 1), None);
        for end in 0..source.len() {
            assert!(inflate(&source[..end], 8192).is_none());
        }
        let mut corrupt = source.to_vec();
        *corrupt.last_mut().unwrap() ^= 1;
        assert_eq!(inflate(&corrupt, 8192), None);
        let source: &[u8] = &[
            120, 1, 1, 11, 0, 244, 255, 104, 101, 108, 108, 111, 32, 119, 111, 114, 108, 100, 26,
            11, 4, 93,
        ];
        let expected = b"hello world".to_vec();
        assert_eq!(inflate(source, expected.len()).unwrap(), expected);
        assert_eq!(inflate(source, expected.len() - 1), None);
        for end in 0..source.len() {
            assert!(inflate(&source[..end], 8192).is_none());
        }
        let mut corrupt = source.to_vec();
        *corrupt.last_mut().unwrap() ^= 1;
        assert_eq!(inflate(&corrupt, 8192), None);
    }
}
