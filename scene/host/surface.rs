//! Orthographic surface chart. The application supplies a regular height field
//! and a palette. Rotating the camera only touches this small host-side mesh.
use super::INPUT;
use std::cell::RefCell;

thread_local! {
    static FRAME: RefCell<Frame> = RefCell::new(Frame::default());
}

#[derive(Default)]
struct Frame {
    rgba: Vec<u8>,
    depth: Vec<f32>,
    vertices: Vec<Vertex>,
    side: usize,
    remaining: usize,
}

#[derive(Clone, Copy, Default)]
struct Vertex {
    x: f32,
    y: f32,
    depth: f32,
    height: f32,
    color: [f32; 4],
}

impl Frame {
    // Each quad is split consistently, sharing its projected vertices with
    // the two adjacent cells. A pixel-sized depth buffer handles folds.
    fn triangle(&mut self, a: Vertex, b: Vertex, c: Vertex) -> Option<()> {
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let ex = c.x - a.x;
        let ey = c.y - a.y;
        let area = dx * ey - dy * ex;
        if area.abs() < 0.00001 || a.height.is_nan() || b.height.is_nan() || c.height.is_nan() {
            return Some(());
        }
        let inv = 1.0 / area;
        let min_x = (a.x.min(b.x).min(c.x).floor() as usize).min(self.side);
        let max_x = (a.x.max(b.x).max(c.x).ceil() as usize).min(self.side);
        let min_y = (a.y.min(b.y).min(c.y).floor() as usize).min(self.side);
        let max_y = (a.y.max(b.y).max(c.y).ceil() as usize).min(self.side);
        self.remaining = self
            .remaining
            .checked_sub((max_y - min_y) * (max_x - min_x))?;
        for y in min_y..max_y {
            let ry = y as f32 + 0.5 - a.y;
            let mut u = ((min_x as f32 + 0.5 - a.x) * ey - ry * ex) * inv;
            let mut v = (ry * dx - (min_x as f32 + 0.5 - a.x) * dy) * inv;
            for x in min_x..max_x {
                let w = 1.0 - u - v;
                if u >= -1e-5 && v >= -1e-5 && w >= -1e-5 {
                    let i = y * self.side + x;
                    let z = w * a.depth + u * b.depth + v * c.depth;
                    let h = w * a.height + u * b.height + v * c.height;
                    if self.depth[i] < z && h.abs() <= 1.00001 {
                        self.depth[i] = z;
                        for channel in 0..4 {
                            let value =
                                w * a.color[channel] + u * b.color[channel] + v * c.color[channel];
                            self.rgba[i * 4 + channel] = (value + 0.5) as u8;
                        }
                    }
                }
                u += ey * inv;
                v -= dy * inv;
            }
        }
        Some(())
    }

    fn render(
        &mut self,
        values: &[f32],
        n: usize,
        side: usize,
        azimuth: f32,
        elevation: f32,
        normal: bool,
    ) -> Option<()> {
        if !(2..=129).contains(&n)
            || !(1..=1024).contains(&side)
            || values.len() != n * n + 256 * 4
            || !azimuth.is_finite()
            || !elevation.is_finite()
        {
            return None;
        }
        let (grid, ramp) = values.split_at(n * n);
        let mut lo = f32::INFINITY;
        let mut hi = f32::NEG_INFINITY;
        for &h in grid {
            if h.is_finite() {
                lo = lo.min(h);
                hi = hi.max(h);
            } else if !h.is_nan() {
                return None;
            }
        }
        let (sa, ca) = azimuth.sin_cos();
        let (se, ce) = elevation.sin_cos();
        let scale = side as f32 * 0.276;
        let center = side as f32 * 0.5;
        self.side = side;
        self.remaining = side * side * 40 + 262144;
        self.depth.resize(side * side, 0.);
        self.depth.fill(f32::NEG_INFINITY);
        self.rgba.resize(side * side * 4, 0);
        self.rgba.fill(0);
        self.vertices.clear();
        self.vertices.reserve(n * n);
        let delta = 2. / (n - 1) as f32;
        for i in 0..n * n {
            let ix = i % n;
            let iz = i / n;
            let x = ix as f32 * delta - 1.;
            let z = iz as f32 * delta - 1.;
            let y = grid[i].clamp(-3., 3.);
            if !y.is_finite() {
                self.vertices.push(Vertex {
                    height: f32::NAN,
                    ..Default::default()
                });
                continue;
            }
            // Estimate a world normal by centered differences, using one-sided
            // differences at the edges and ignoring holes in the function.
            let sample = |idx: usize| {
                let value = grid[idx];
                if value.is_finite() {
                    value.clamp(-3., 3.)
                } else {
                    y
                }
            };
            let slope = |offset: usize, step: usize| {
                let left = if offset == 0 { i } else { i - step };
                let right = if offset + 1 == n { i } else { i + step };
                (sample(left) - sample(right)) / (delta * ((right - left) / step) as f32)
            };
            let nx = slope(ix, 1);
            let nz = slope(iz, n);
            let inverse = 1. / (nx * nx + nz * nz + 1.).sqrt();
            let position = if hi - lo < 1e-6 {
                0.5
            } else {
                (grid[i] - lo) / (hi - lo)
            };
            let start = 4 * ((position * 255. + 0.5) as usize).min(255);
            let mut color = [0.; 4];
            if normal {
                color = [
                    (1. + nx * inverse) * 127.5,
                    (1. + inverse) * 127.5,
                    (1. + nz * inverse) * 127.5,
                    255.,
                ];
            } else {
                color.copy_from_slice(&ramp[start..start + 4]);
            }
            let light = 0.57 + 0.43 * ((-0.45 * nx + 0.82 + 0.35 * nz) * inverse).clamp(0., 1.);
            for value in &mut color[..3] {
                *value *= light;
            }
            let d = x * sa + z * ca;
            self.vertices.push(Vertex {
                x: center + scale * (x * ca - z * sa),
                y: center + scale * (d * se - y * ce),
                depth: d * ce + y * se,
                height: y,
                color,
            });
        }
        for row in 0..n - 1 {
            for column in 0..n - 1 {
                let i = row * n + column;
                let vs = &self.vertices;
                let (a, b, c, d) = (vs[i], vs[i + 1], vs[i + n + 1], vs[i + n]);
                self.triangle(a, b, c)?;
                self.triangle(a, c, d)?;
            }
        }
        Some(())
    }
}

#[no_mangle]
pub extern "C" fn surface_plot(
    n: usize,
    side: usize,
    azimuth: f32,
    elevation: f32,
    normal: bool,
) -> *const u8 {
    INPUT.with_borrow(|values| {
        FRAME.with_borrow_mut(|frame| {
            if frame
                .render(values, n, side, azimuth, elevation, normal)
                .is_some()
            {
                frame.rgba.as_ptr()
            } else {
                std::ptr::null()
            }
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn camera_clipping_and_holes() {
        let mut data = vec![0.; 9 + 1024];
        data[9..].fill(255.);
        let mut frame = Frame::default();
        frame
            .render(&data, 3, 100, 0., std::f32::consts::FRAC_PI_2, false)
            .unwrap();
        assert_eq!(frame.rgba[(50 * 100 + 50) * 4 + 3], 255);
        let coverage = frame.rgba.chunks_exact(4).filter(|v| v[3] != 0).count();
        assert!((2900..3250).contains(&coverage));
        frame.render(&data, 3, 100, 0., 0., false).unwrap();
        assert!(frame.rgba.iter().all(|v| *v == 0));
        data[..9].fill(2.);
        frame.render(&data, 3, 100, 0., 0.7, false).unwrap();
        assert!(frame.rgba.iter().all(|v| *v == 0));
        data[..9].fill(f32::NAN);
        frame.render(&data, 3, 100, 0., 0.7, false).unwrap();
        assert!(frame.rgba.iter().all(|v| *v == 0));
        assert!(frame.render(&data, 3, 1025, 0., 0., false).is_none());
        assert!(frame.render(&data, 2, 64, 0., 0., false).is_none());
    }
    #[test]
    fn nearest_visible_side_wins_regardless_of_order() {
        let mut frame = Frame {
            side: 16,
            depth: vec![f32::NEG_INFINITY; 256],
            rgba: vec![0; 1024],
            remaining: 2048,
            ..Default::default()
        };
        for depth in [0.1, 0.9, 0.3] {
            let point = |x, y| Vertex {
                x,
                y,
                depth,
                height: 0.,
                color: [depth * 100.; 4],
            };
            frame
                .triangle(point(0., 0.), point(16., 0.), point(0., 16.))
                .unwrap();
        }
        assert_eq!(frame.rgba[4 * 17], 90);
    }
}
