//! Unit-step displacement of a damped mass starting at rest. Sample once per
//! distinct curve. Browsers interpolate these stops on the compositor timeline.
use std::{cell::RefCell, f64::consts::TAU};

const SEGMENTS: usize = 96;

fn step(t: f64, damping: f64) -> f64 {
    let d = damping.clamp(0.01, 8.0);
    let delta = 1.0 - d * d;
    if delta.abs() < 1e-6 {
        1.0 - (1.0 + t) * (-t).exp()
    } else if delta > 0.0 {
        let k = delta.sqrt();
        1.0 - (-d * t).exp() * ((k * t).cos() + d * (k * t).sin() / k)
    } else {
        let k = (-delta).sqrt();
        let slow = -d + k;
        let fast = -d - k;
        1.0 - (slow * (fast * t).exp() - fast * (slow * t).exp()) / (2.0 * k)
    }
}

thread_local! {
    static STOPS: RefCell<[f32; SEGMENTS+1]> = const {RefCell::new([0.0; SEGMENTS+1])};
}

#[no_mangle]
pub extern "C" fn spring_curve(duration: f64, response: f64, damping: f64) -> *const f32 {
    if !duration.is_finite()
        || !response.is_finite()
        || !damping.is_finite()
        || response <= 0.0
        || duration <= 0.0
    {
        return std::ptr::null();
    }
    STOPS.with_borrow_mut(|stops| {
        let interval = TAU * (duration / response).min(12.0) / SEGMENTS as f64;
        for (i, point) in stops.iter_mut().enumerate() {
            *point = step(interval * i as f64, damping) as f32;
        }
        stops[SEGMENTS] = 1.0;
        stops.as_ptr()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn spring_crosses_target_only_when_under_damped() {
        assert!(step(3.6, 0.5) > 1.15);
        for damping in [0.4, 0.99999999, 1.0, 1.00000001, 1.5, 4.0] {
            assert!(step(0.0, damping).abs() < 1e-9);
            assert!((1.0 - step(100.0, damping)).abs() < 1e-5);
            if damping >= 1.0 {
                for i in 0..120 {
                    let t = i as f64 / 10.0;
                    assert!(step(t, damping) <= step(t + 0.1, damping));
                }
            }
        }
        assert!(spring_curve(0., 0., f64::NAN).is_null());
    }
}
