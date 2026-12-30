//! Decode application-provided RIFF/WAVE buffers into planar Float32 for
//! Swift's AVAudioPCMBuffer. Scratch memory is private to one preview worker.
use std::cell::RefCell;

const MAX_BYTES: usize = 48 * 1024 * 1024;
const MAX_SAMPLES: usize = 8 * 1024 * 1024;
const MAX_CHANNELS: usize = 8;

fn short(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}
fn long(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

struct Wave<'a> {
    data: &'a [u8],
    rate: u32,
    channels: usize,
    bytes: usize,
    float: bool,
}

impl<'a> Wave<'a> {
    fn parse(file: &'a [u8]) -> Option<Self> {
        if file.get(..4)? != b"RIFF" || file.get(8..12)? != b"WAVE" {
            return None;
        }
        let end = (long(file, 4)? as usize).checked_add(8)?;
        let mut input = file.get(12..end)?;
        let (mut format, mut data) = (None, None);
        while !input.is_empty() {
            let tag = input.get(..4)?;
            let len = long(input, 4)? as usize;
            let body = input.get(8..)?.get(..len)?;
            match tag {
                b"fmt " => format = Some(body),
                b"data" => data = Some(body),
                _ => {}
            }
            if format.is_some() && data.is_some() {
                break;
            }
            input = input.get(8 + len + (len & 1)..)?;
        }
        let format = format?;
        let data = data?;
        let mut encoding = short(format, 0)?;
        let channels = short(format, 2)? as usize;
        let rate = long(format, 4)?;
        let stride = short(format, 12)? as usize;
        let bits = short(format, 14)?;
        if encoding == 0xfffe {
            if short(format, 16)? < 22
                || format.get(26..40)? != [0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113]
            {
                return None;
            }
            encoding = short(format, 24)?;
        }
        if !matches!((encoding, bits), (1, 8 | 16 | 24 | 32) | (3, 32 | 64))
            || !(1..=MAX_CHANNELS).contains(&channels)
            || !(1..=384000).contains(&rate)
            || stride != channels * (bits as usize / 8)
            || data.len() % stride != 0
        {
            return None;
        }
        Some(Self {
            data,
            rate,
            channels,
            bytes: bits as usize / 8,
            float: encoding == 3,
        })
    }

    fn frames(&self) -> usize {
        self.data.len() / (self.channels * self.bytes)
    }
    fn read(&self, start: usize, requested: usize, out: &mut Vec<f32>) -> Option<usize> {
        let count = requested.min(self.frames().saturating_sub(start));
        let samples = count.checked_mul(self.channels)?;
        if samples > MAX_SAMPLES {
            return None;
        }
        out.resize(samples, 0.);
        if samples == 0 {
            return Some(0);
        }
        let stride = self.channels * self.bytes;
        let data = &self.data[start * stride..(start + count) * stride];
        for (i, frame) in data.chunks_exact(stride).enumerate() {
            for (c, raw) in frame.chunks_exact(self.bytes).enumerate() {
                let sample = match (self.float, self.bytes) {
                    (false, 1) => (raw[0] as f32 - 128.) / 128.,
                    (false, 2) => i16::from_le_bytes([raw[0], raw[1]]) as f32 / 32768.,
                    (false, 3) => {
                        i32::from_le_bytes([0, raw[0], raw[1], raw[2]]) as f32 / 2147483648.
                    }
                    (false, 4) => i32::from_le_bytes(raw.try_into().ok()?) as f32 / 2147483648.,
                    (true, 4) => f32::from_le_bytes(raw.try_into().ok()?),
                    (true, 8) => f64::from_le_bytes(raw.try_into().ok()?) as f32,
                    _ => return None,
                };
                out[c * count + i] = if sample.is_finite() { sample } else { 0. };
            }
        }
        Some(count)
    }
}

#[derive(Default)]
struct Scratch {
    bytes: Vec<u8>,
    pcm: Vec<f32>,
    // [rate, channels, total frames, decoded frames]
    info: [u32; 4],
}

thread_local! {
    static SCRATCH:RefCell<Scratch>=RefCell::new(Scratch::default());
}

#[no_mangle]
pub extern "C" fn wave_reserve(bytes: usize) -> *mut u8 {
    if !(12..=MAX_BYTES).contains(&bytes) {
        return std::ptr::null_mut();
    }
    SCRATCH.with_borrow_mut(|s| {
        s.bytes.resize(bytes, 0);
        s.bytes.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn wave_decode(start: usize, frames: usize) -> *const u32 {
    SCRATCH.with_borrow_mut(|s| {
        let Some(wave) = Wave::parse(&s.bytes) else {
            return std::ptr::null();
        };
        let Some(read) = wave.read(start, frames, &mut s.pcm) else {
            return std::ptr::null();
        };
        s.info = [
            wave.rate,
            wave.channels as u32,
            wave.frames() as u32,
            read as u32,
        ];
        s.info.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn wave_pcm() -> *const f32 {
    SCRATCH.with_borrow(|s| s.pcm.as_ptr())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn riff(bits: u16, tag: u16, channels: u16, data: &[u8]) -> Vec<u8> {
        let mut result = b"RIFF\0\0\0\0WAVEJUNK\x01\0\0\0x\0fmt \x10\0\0\0".to_vec();
        let stride = channels * (bits / 8);
        for n in [tag, channels] {
            result.extend(n.to_le_bytes())
        }
        result.extend(44100u32.to_le_bytes());
        result.extend((44100u32 * stride as u32).to_le_bytes());
        result.extend(stride.to_le_bytes());
        result.extend(bits.to_le_bytes());
        result.extend(b"data");
        result.extend((data.len() as u32).to_le_bytes());
        result.extend(data);
        let len = result.len() as u32;
        result[4..8].copy_from_slice(&(len - 8).to_le_bytes());
        result
    }

    #[test]
    fn stereo_offsets_split_channels_and_clip_to_end() {
        let input = riff(16, 1, 2, &[0, 128, 0, 64, 0, 0, 0, 192, 0, 32, 0, 0]);
        let wave = Wave::parse(&input).unwrap();
        let mut pcm = vec![];
        assert_eq!(wave.frames(), 3);
        assert_eq!(wave.read(0, 3, &mut pcm), Some(3));
        assert_eq!(pcm, [-1., 0., 0.25, 0.5, -0.5, 0.]);
        assert_eq!(wave.read(1, usize::MAX, &mut pcm), Some(2));
        assert_eq!(pcm, [0., 0.25, -0.5, 0.]);
        assert_eq!(wave.read(usize::MAX, 10, &mut pcm), Some(0));
    }

    #[test]
    fn handles_u8_signed_24_and_float_without_nonfinite_samples() {
        let mut pcm = vec![];
        for (bits, tag, raw) in [
            (8, 1, vec![0, 128, 192]),
            (24, 1, vec![0, 0, 128, 0, 0, 0, 0, 0, 64]),
            (
                32,
                3,
                [-1.0f32, f32::NAN, 0.5]
                    .iter()
                    .flat_map(|f| f.to_le_bytes())
                    .collect(),
            ),
        ] {
            let bytes = riff(bits, tag, 1, &raw);
            let wave = Wave::parse(&bytes).unwrap();
            wave.read(0, 3, &mut pcm).unwrap();
            assert_eq!(pcm, [-1., 0., 0.5]);
        }
    }

    #[test]
    fn rejects_invalid_headers_and_truncated_chunks() {
        let input = riff(16, 1, 1, &[0, 0, 1, 0]);
        for len in 0..input.len() {
            assert!(Wave::parse(&input[..len]).is_none())
        }
        for i in [4, 16, 26, 50] {
            let mut bad = input.clone();
            bad[i..i + 4].copy_from_slice(&u32::MAX.to_le_bytes());
            assert!(Wave::parse(&bad).is_none());
        }
        assert!(Wave::parse(&riff(16, 1, 0, &[])).is_none());
        assert!(Wave::parse(&riff(16, 1, 1, &[0])).is_none());
        assert!(Wave::parse(&riff(16, 2, 1, &[0, 0])).is_none());
        assert!(wave_reserve(MAX_BYTES + 1).is_null());
    }
}
