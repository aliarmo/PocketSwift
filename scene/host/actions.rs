//! Retained SCNAction clocks. Rebase each node on its last rendered pose when
//! Swift changes the tree. Motion stays in local coordinates, separately from
//! the orbit camera. Only the hot, dense 24-float rows survive in INPUT.
use crate::INPUT;
use std::{cell::RefCell, collections::BTreeMap};

#[derive(Default)]
struct Track {
    orientation: u32,
    sequence: u32,
    rate: [f32; 3],
    offset: [f32; 3],
    speed: f32,
    remaining: f32,
}

type Tracks = BTreeMap<u32, Track>;
thread_local! {
    static TRACKS: RefCell<Tracks> = const { RefCell::new(BTreeMap::new()) };
}

fn rebase(input: &mut [f32], elapsed: f32, tracks: &mut Tracks) -> Option<f32> {
    if input.len() % 28 != 0 || input.len() > 28 * 4096 || !elapsed.is_finite() || elapsed < 0. {
        return None;
    }
    let (rows, identity) = input.split_at_mut(input.len() / 28 * 24);
    let mut next = Tracks::new();
    let mut until = 0_f32;
    for (row, keys) in rows.chunks_exact_mut(24).zip(identity.chunks_exact(4)) {
        let id = keys[0] as u32;
        let orientation = keys[1] as u32;
        let sequence = keys[2] as u32;
        let speed = keys[3].max(0.);
        if id == 0 || next.contains_key(&id) {
            return None;
        }
        let mut offset = [0.; 3];
        let mut remaining = if row[19] < 0. { f32::INFINITY } else { row[19] };
        if let Some(previous) = tracks.get(&id) {
            let dt = (elapsed * previous.speed).min(previous.remaining);
            if previous.orientation == orientation {
                for (j, value) in offset.iter_mut().enumerate() {
                    *value = previous.offset[j] + previous.rate[j] * dt;
                }
            }
            // A new invocation starts a fresh clock, even for identical rates.
            if previous.sequence == sequence {
                remaining = previous.remaining - dt;
            }
        }
        let rate = [row[16], row[17], row[18]];
        for i in 0..3 {
            row[10 + i] += offset[i];
            row[16 + i] = rate[i] * speed;
        }
        let seconds = if speed == 0. || rate == [0.; 3] {
            0.
        } else {
            remaining / speed
        };
        until = until.max(seconds);
        row[19] = if seconds.is_infinite() { -1. } else { seconds };
        next.insert(
            id,
            Track {
                orientation,
                sequence,
                rate,
                offset,
                speed,
                remaining,
            },
        );
    }
    *tracks = next;
    Some(until)
}

#[no_mangle]
pub extern "C" fn actions(elapsed: f32) -> f32 {
    INPUT.with_borrow_mut(|input| {
        TRACKS.with_borrow_mut(|tracks| {
            if !input.iter().all(|x| x.is_finite()) {
                return -1.;
            }
            let Some(until) = rebase(input, elapsed, tracks) else {
                return -1.;
            };
            input.truncate(input.len() / 28 * 24);
            until
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn node(id: f32, rate: [f32; 3], seconds: f32, speed: f32, seq: f32) -> [f32; 28] {
        let mut values = [0.; 28];
        values[16..19].copy_from_slice(&rate);
        values[19] = seconds;
        values[24..].copy_from_slice(&[id, 0., seq, speed]);
        values
    }
    fn pair(a: [f32; 28], b: [f32; 28]) -> Vec<f32> {
        [&a[..24], &b[..24], &a[24..], &b[24..]].concat()
    }
    #[test]
    fn stop_and_reorder_without_moving_the_sibling() {
        let mut tracks = Tracks::new();
        let a = node(1., [0., 0., 2.], -1., 1., 1.);
        let b = node(2., [1., 0., 0.], 3., 1., 1.);
        assert_eq!(
            rebase(&mut pair(a, b), 0., &mut tracks),
            Some(f32::INFINITY)
        );
        let stopped = node(1., [0.; 3], 0., 1., 2.);
        let mut change = pair(b, stopped);
        assert_eq!(rebase(&mut change, 2., &mut tracks), Some(1.));
        assert_eq!(change[10], 2.);
        assert_eq!(change[24 + 12], 4.);
        let mut finish = pair(stopped, b);
        assert_eq!(rebase(&mut finish, 1.1, &mut tracks), Some(0.));
        assert_eq!(finish[12], 4.);
        assert_eq!(finish[24 + 10], 3.);
    }
    #[test]
    fn speed_pause_resume_restart_and_explicit_orientation() {
        let mut tracks = Tracks::new();
        let a = node(8., [0., 1., 0.], 8., 2., 1.);
        assert_eq!(rebase(&mut { a }, 0., &mut tracks), Some(4.));
        let mut paused = node(8., [0., 1., 0.], 8., 0., 1.);
        assert_eq!(rebase(&mut paused, 1.5, &mut tracks), Some(0.));
        assert_eq!(paused[11], 3.);
        let mut resume = a;
        assert_eq!(rebase(&mut resume, 32., &mut tracks), Some(2.5));
        assert_eq!(resume[11], 3.);
        let mut restart = a;
        restart[26] = 2.;
        assert_eq!(rebase(&mut restart, 1., &mut tracks), Some(4.));
        assert_eq!(restart[11], 5.);
        let mut reset = a;
        reset[25] = 1.;
        reset[26] = 2.;
        reset[11] = 0.5;
        assert_eq!(rebase(&mut reset, 1., &mut tracks), Some(3.));
        assert_eq!(reset[11], 0.5);
        assert_eq!(rebase(&mut pair(a, a), 0., &mut tracks), None);
    }
}
