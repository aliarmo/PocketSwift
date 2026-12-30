use crate::{INPUT, OUTPUT};
use std::cell::RefCell;
use std::f32::consts::{PI, TAU};

type Vec3 = [f32; 3];
type Matrix = [f32; 16];
type Vertex = [f32; 6];

#[derive(Default)]
struct Mesh {
    vertices: Vec<Vertex>,
    indices: Vec<u16>,
}
impl Mesh {
    fn surface(&mut self, cols: usize, rows: usize, sample: impl Fn(f32, f32) -> Vertex) {
        let base = self.vertices.len();
        for y in 0..=rows {
            for x in 0..=cols {
                self.vertices
                    .push(sample(x as f32 / cols as f32, y as f32 / rows as f32));
                if y < rows && x < cols {
                    let a = (base + y * (cols + 1) + x) as u16;
                    let b = a + cols as u16 + 1;
                    self.indices
                        .extend_from_slice(&[a, b, a + 1, a + 1, b, b + 1]);
                }
            }
        }
    }
    fn build(&mut self, kind: u32, [a, b, c]: Vec3, u: usize, v: usize) {
        self.vertices.clear();
        self.indices.clear();
        let u = u.clamp(3, 192);
        let v = v.clamp(3, 128);
        match kind {
            1 => self.surface(u, v, |s, t| {
                let (sy, cy) = (s * TAU).sin_cos();
                let (sp, cp) = (t * TAU).sin_cos();
                let r = a + b * cp;
                [r * cy, b * sp, r * sy, cy * cp, sp, sy * cp]
            }),
            2 => self.surface(u, v, |s, t| {
                let (sy, cy) = (s * TAU).sin_cos();
                let (sp, cp) = ((t - 0.5) * PI).sin_cos();
                [a * cy * cp, a * sp, a * sy * cp, cy * cp, sp, sy * cp]
            }),
            3 | 4 => {
                let sizes = [a, b, c];
                for axis in 0..3 {
                    if kind == 4 && axis != 2 {
                        continue;
                    }
                    for sign in [-1., 1.] {
                        if kind == 4 && sign < 0. {
                            continue;
                        }
                        let h = (axis + 1) % 3;
                        let k = (axis + 2) % 3;
                        self.surface(1, 1, |s, t| {
                            let mut p = [0.; 6];
                            p[axis] = sign * sizes[axis] / 2.;
                            p[axis + 3] = sign;
                            p[h] = (s - 0.5) * sizes[h] * sign;
                            p[k] = (t - 0.5) * sizes[k];
                            p
                        })
                    }
                }
            }
            5 | 6 => {
                let top = if kind == 6 { c } else { a };
                let slope = (a - top) / b.max(1e-4);
                let norm = (slope * slope + 1.).sqrt().recip();
                self.surface(u, 1, |s, t| {
                    let (sy, cy) = (s * TAU).sin_cos();
                    let r = a + (top - a) * t;
                    [
                        cy * r,
                        (t - 0.5) * b,
                        sy * r,
                        cy * norm,
                        slope * norm,
                        sy * norm,
                    ]
                });
                for (r, sign) in [(a, -1.), (top, 1.)] {
                    self.surface(u, 1, |s, t| {
                        let (sy, cy) = (s * TAU).sin_cos();
                        [cy * r * t, b * sign / 2., sy * r * t, 0., sign, 0.]
                    });
                }
            }
            _ => {}
        }
    }
}

thread_local! {
    static MESH:RefCell<Mesh>=RefCell::new(Mesh::default());
}
#[no_mangle]
pub extern "C" fn mesh(kind: u32, a: f32, b: f32, c: f32, u: usize, v: usize) -> usize {
    MESH.with_borrow_mut(|m| {
        m.build(kind, [a, b, c], u, v);
        m.indices.len()
    })
}
#[no_mangle]
pub extern "C" fn vertices() -> *const Vertex {
    MESH.with_borrow(|m| m.vertices.as_ptr())
}
#[no_mangle]
pub extern "C" fn vertex_count() -> usize {
    MESH.with_borrow(|m| m.vertices.len())
}
#[no_mangle]
pub extern "C" fn indices() -> *const u16 {
    MESH.with_borrow(|m| m.indices.as_ptr())
}

// Column-major T * Rz * Ry * Rx * S, matching the transform expected by WebGL.
fn transform(position: Vec3, angles: Vec3, [a, b, c]: Vec3) -> Matrix {
    let [x, y, z] = angles;
    let (sx, cx) = x.sin_cos();
    let (sy, cy) = y.sin_cos();
    let (sz, cz) = z.sin_cos();
    [
        a * cz * cy,
        a * sz * cy,
        -a * sy,
        0.,
        b * (cz * sy * sx - sz * cx),
        b * (sz * sy * sx + cz * cx),
        b * cy * sx,
        0.,
        c * (cz * sy * cx + sz * sx),
        c * (sz * sy * cx - cz * sx),
        c * cy * cx,
        0.,
        position[0],
        position[1],
        position[2],
        1.,
    ]
}

fn product(lhs: &[f32], rhs: &Matrix) -> Matrix {
    let mut result = [0.; 16];
    for col in 0..4 {
        for row in 0..4 {
            for j in 0..4 {
                result[4 * col + row] += lhs[4 * j + row] * rhs[4 * col + j]
            }
        }
    }
    result
}

// 24 floats per preorder node. Static mesh and material data stay on the GPU.
// The hot path only updates the matrix buffer.
fn matrices(input: &[f32], time: f32, yaw: f32, pitch: f32, out: &mut Vec<f32>) -> bool {
    if input.len() % 24 != 0 || input.len() > 24 * 4096 {
        return false;
    }
    out.clear();
    out.extend_from_slice(&transform([0.; 3], [pitch, yaw, 0.], [1.; 3]));
    for (i, n) in input.chunks_exact(24).enumerate() {
        let parent = n[0] as usize;
        if parent > i {
            return false;
        }
        let t = if n[19] < 0. { time } else { time.min(n[19]) };
        let local = transform(
            [n[7], n[8], n[9]],
            [n[10] + t * n[16], n[11] + t * n[17], n[12] + t * n[18]],
            [n[13], n[14], n[15]],
        );
        let world = product(&out[parent * 16..], &local);
        out.extend_from_slice(&world);
    }
    true
}
#[no_mangle]
pub extern "C" fn transforms(time: f32, yaw: f32, pitch: f32) -> *const f32 {
    INPUT.with_borrow(|input| {
        OUTPUT.with_borrow_mut(|out| {
            if matrices(input, time, yaw, pitch, out) {
                out.as_ptr()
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
    fn closed_torus_and_bounded_meshes() {
        let mut m = Mesh::default();
        m.build(1, [1., 0.25, 0.], 16, 8);
        assert_eq!(m.vertices.len(), 17 * 9);
        assert_eq!(m.indices.len(), 16 * 8 * 6);
        assert!((m.vertices[16][0] - 1.25).abs() < 1e-5);
        for kind in 1..=6 {
            m.build(kind, [1.; 3], usize::MAX, usize::MAX);
            assert!(m.vertices.len() < 65536);
            assert!(m.indices.iter().all(|&i| (i as usize) < m.vertices.len()));
            for v in &m.vertices {
                assert!((v[3] * v[3] + v[4] * v[4] + v[5] * v[5] - 1.).abs() < 1e-4)
            }
        }
    }
    #[test]
    fn inherited_motion_and_invalid_parent() {
        let mut data = [0.; 48];
        data[13..16].fill(1.);
        data[18] = PI / 2.;
        data[19] = 1.;
        data[24] = 1.;
        data[31] = 3.;
        data[37..40].fill(1.);
        let mut out = Vec::new();
        assert!(matrices(&data, 2., 0., 0., &mut out));
        assert!((out[45] - 3.).abs() < 1e-5);
        data[24] = 2.;
        assert!(!matrices(&data, 0., 0., 0., &mut out));
    }
}
