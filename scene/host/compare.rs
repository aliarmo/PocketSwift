//! Immutable web and native RGBA, an opaque heat map, then two bytes of
//! precomputed intensity and max error per pixel. Allocate all storage before
//! returning JS views so moving the threshold cannot invalidate ImageData.
use std::cell::RefCell;

const MAX_PIXELS: usize = 1_048_576;
const STRIDE: usize = 14;
thread_local! {
    static FRAMES: RefCell<Vec<u8>>=const{RefCell::new(Vec::new())};
}

#[no_mangle]
pub extern "C" fn comparison_buffer(pixels: usize) -> *mut u8 {
    if !(1..=MAX_PIXELS).contains(&pixels) {
        return std::ptr::null_mut();
    }
    FRAMES.with_borrow_mut(|bytes| {
        bytes.resize(STRIDE * pixels, 0);
        bytes.as_mut_ptr()
    })
}

// Bounds are half-open. System bars outside the region do not participate in
// either the mean error or the count and are painted with a solid neutral tone.
#[no_mangle]
pub extern "C" fn analyze_region(
    width: usize,
    height: usize,
    left: usize,
    top: usize,
    right: usize,
    bottom: usize,
) -> f64 {
    FRAMES.with_borrow_mut(|buffer| {
        let pixels = buffer.len() / STRIDE;
        if width.checked_mul(height) != Some(pixels)
            || left >= right
            || top >= bottom
            || right > width
            || bottom > height
        {
            return -1.0;
        }
        let (inputs, cache) = buffer.split_at_mut(pixels * 12);
        let (web, ios) = inputs.split_at(pixels * 4);
        cache.fill(0);
        let mut sum = 0u32;
        for y in top..bottom {
            let range = y * width + left..y * width + right;
            for i in range {
                let a = &web[i * 4..][..3];
                let b = &ios[i * 4..][..3];
                let r = a[0].abs_diff(b[0]);
                let g = a[1].abs_diff(b[1]);
                let blue = a[2].abs_diff(b[2]);
                sum += u32::from(r) + u32::from(g) + u32::from(blue);
                let gray = (u16::from(a[0]) + 2 * u16::from(a[1]) + u16::from(a[2])) >> 4;
                cache[2 * i] = gray as u8 + 17;
                cache[2 * i + 1] = r.max(g).max(blue);
            }
        }
        f64::from(sum) / ((right - left) * (bottom - top) * 3) as f64
    })
}

#[no_mangle]
pub extern "C" fn compare_frames(threshold: u8) -> usize {
    FRAMES.with_borrow_mut(|buffer| {
        let pixels = buffer.len() / STRIDE;
        let (frames, cache) = buffer.split_at_mut(12 * pixels);
        let output = &mut frames[8 * pixels..];
        let mut changed = 0;
        for (pair, out) in cache.chunks_exact(2).zip(output.chunks_exact_mut(4)) {
            let dim = pair[0];
            let delta = pair[1];
            let color = if dim == 0 {
                [12, 14, 20, 255]
            } else if delta > threshold {
                changed += 1;
                [255, 160 - (delta >> 1), 70, 255]
            } else {
                [dim, dim + 3, dim + 10, 255]
            };
            out.copy_from_slice(&color);
        }
        changed
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn same_sample_reuses_inputs_at_different_tolerances() {
        let originals = [
            0, 1, 2, 255, 255, 255, 255, 255, 0, 25, 2, 255, 120, 255, 255, 255,
        ];
        let ptr = comparison_buffer(2);
        FRAMES.with_borrow_mut(|bytes| bytes[..16].copy_from_slice(&originals));
        assert_eq!(analyze_region(2, 1, 0, 0, 2, 1), 26.5);
        assert_eq!(compare_frames(24), 1);
        FRAMES.with_borrow(|bytes| {
            assert_eq!(bytes[20], 255);
            assert!(bytes[16] < 100);
        });
        assert_eq!(compare_frames(23), 2);
        assert_eq!(compare_frames(135), 0);
        FRAMES.with_borrow(|bytes| {
            assert_eq!(&bytes[..16], &originals);
            assert_eq!(bytes.as_ptr(), ptr.cast_const());
        });
    }
    #[test]
    fn insets_exclude_system_pixels_and_change_the_denominator() {
        comparison_buffer(9);
        FRAMES.with_borrow_mut(|bytes| {
            bytes.fill(0);
            bytes[36..72].fill(255);
            bytes[52..56].copy_from_slice(&[30, 60, 90, 255])
        });
        assert_eq!(analyze_region(3, 3, 1, 1, 2, 2), 60.);
        assert_eq!(compare_frames(89), 1);
        assert_eq!(compare_frames(90), 0);
        assert_eq!(analyze_region(3, 3, 0, 0, 3, 3), (255. * 8. + 60.) / 9.);
        assert_eq!(compare_frames(90), 8);
    }
    #[test]
    fn invalid_frame_count_is_rejected() {
        assert!(comparison_buffer(0).is_null());
        assert!(comparison_buffer(MAX_PIXELS + 1).is_null());
        comparison_buffer(4);
        assert_eq!(analyze_region(2, 2, 1, 1, 3, 2), -1.);
        assert_eq!(analyze_region(2, 2, 0, 1, 2, 1), -1.);
        assert_eq!(analyze_region(usize::MAX, 2, 0, 1, 2, 2), -1.);
    }
}
