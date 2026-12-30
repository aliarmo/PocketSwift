//! Smooth, possibly nonuniform, grids. Subdivide in parameter space so a
//! moving interior control point moves both the geometry and its color.
//! This uses one shared RGBA scratch buffer per renderer, never per node.
use super::INPUT;
use std::cell::RefCell;

thread_local! {
    static IMAGE: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}
type Vertex = [f32; 6]; // x, y, straight sRGB and opacity (0..255)

fn interpolate(row: &[Vertex], span: usize, t: f32, smooth: bool) -> Vertex {
    let (b, c) = (row[span], row[span + 1]);
    let a = row[span.saturating_sub(1)];
    let d = row[(span + 2).min(row.len() - 1)];
    std::array::from_fn(|i| {
        let delta = c[i] - b[i];
        if i >= 2 && !smooth {
            return b[i] + delta * t;
        }
        // Hermite with one-sided tangents along the boundaries. A regular
        // grid stays regular even at the first and last segment.
        let m = if span == 0 {
            delta
        } else {
            (c[i] - a[i]) * 0.5
        };
        let n = if span + 2 == row.len() {
            delta
        } else {
            (d[i] - b[i]) * 0.5
        };
        b[i] + t * (m + t * (3. * delta - 2. * m - n + t * (m + n - 2. * delta)))
    })
}

fn spline(row: &[Vertex], steps: usize, smooth: bool) -> Vec<Vertex> {
    let mut out = Vec::with_capacity(steps * (row.len() - 1) + 1);
    for i in 0..row.len() - 1 {
        for k in 0..steps {
            out.push(interpolate(row, i, k as f32 / steps as f32, smooth));
        }
    }
    out.push(*row.last().unwrap());
    out
}

struct Raster<'a> {
    width: usize,
    height: usize,
    budget: usize,
    data: &'a mut [u8],
}

impl Raster<'_> {
    fn triangle(&mut self, a: Vertex, b: Vertex, c: Vertex) -> Option<()> {
        let (bx, by) = (b[0] - a[0], b[1] - a[1]);
        let (cx, cy) = (c[0] - a[0], c[1] - a[1]);
        let area = bx * cy - by * cx;
        if area.abs() < 1e-6 {
            return Some(());
        }
        let bounds = |i: usize, limit: usize| {
            let min = a[i].min(b[i]).min(c[i]);
            let max = a[i].max(b[i]).max(c[i]);
            (min.floor() as usize).min(limit)..(max.ceil() as usize).min(limit)
        };
        let xs = bounds(0, self.width);
        let ys = bounds(1, self.height);
        // Hostile or heavily folded meshes can make every triangle cover
        // the entire screen. Bound work even for in-range input coordinates.
        self.budget = self.budget.checked_sub(xs.len() * ys.len())?;
        let scale = 1.0 / area;
        for y in ys {
            let dy = y as f32 + 0.5 - a[1];
            for x in xs.clone() {
                let dx = x as f32 + 0.5 - a[0];
                let u = (dx * cy - dy * cx) * scale;
                let v = (dy * bx - dx * by) * scale;
                if u < -0.00001 || v < -0.00001 || u + v > 1.00001 {
                    continue;
                }
                let offset = 4 * (y * self.width + x);
                for i in 2..6 {
                    let value = a[i] + u * (b[i] - a[i]) + v * (c[i] - a[i]);
                    self.data[offset + i - 2] = (value + 0.5) as u8;
                }
            }
        }
        Some(())
    }
}

fn rasterize(
    input: &[f32],
    columns: usize,
    rows: usize,
    width: usize,
    height: usize,
    smooth: bool,
    image: &mut Vec<u8>,
) -> Option<()> {
    if !(2..=64).contains(&columns)
        || !(2..=64).contains(&rows)
        || !(1..=1024).contains(&width)
        || !(1..=1024).contains(&height)
        || input.len() != 4 + 6 * columns * rows
        || !input.iter().all(|v| v.is_finite() && v.abs() <= 1024.)
    {
        return None;
    }
    let dx = (width / (6 * (columns - 1)))
        .clamp(1, 16)
        .min(160 / (columns - 1));
    let dy = (height / (6 * (rows - 1)))
        .clamp(1, 16)
        .min(160 / (rows - 1));
    let vertices: Vec<Vertex> = input[4..]
        .chunks_exact(6)
        .map(|p| {
            [
                p[0] * width as f32,
                p[1] * height as f32,
                p[2],
                p[3],
                p[4],
                p[5],
            ]
        })
        .collect();
    let grid: Vec<_> = vertices
        .chunks_exact(columns)
        .map(|row| spline(row, dx, smooth))
        .collect();
    let count = grid[0].len();
    let mut column = Vec::with_capacity(rows);
    let mut last: Vec<Vertex> = vec![];
    let bg = [
        input[0] as u8,
        input[1] as u8,
        input[2] as u8,
        input[3] as u8,
    ];
    image.resize(width * height * 4, 0);
    for pixel in image.chunks_exact_mut(4) {
        pixel.copy_from_slice(&bg);
    }
    let mut raster = Raster {
        width,
        height,
        budget: width * height * 20 + 131072,
        data: image,
    };
    for x in 0..count {
        column.clear();
        column.extend(grid.iter().map(|row| row[x]));
        let next = spline(&column, dy, smooth);
        if x != 0 {
            for y in 1..next.len() {
                raster.triangle(last[y - 1], next[y - 1], next[y])?;
                raster.triangle(last[y - 1], next[y], last[y])?;
            }
        }
        last = next;
    }
    Some(())
}

#[no_mangle]
pub extern "C" fn mesh_gradient(
    columns: usize,
    rows: usize,
    width: usize,
    height: usize,
    smooth: bool,
) -> *const u8 {
    INPUT.with_borrow(|data| {
        IMAGE.with_borrow_mut(|out| {
            if rasterize(data, columns, rows, width, height, smooth, out).is_some() {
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
    fn regular_grid_has_no_seams_and_tracks_alpha() {
        let grid = [
            1., 2., 3., 4., 0., 0., 255., 0., 0., 0., 1., 0., 0., 255., 0., 0., 0., 1., 255., 0.,
            0., 255., 1., 1., 0., 255., 0., 255.,
        ];
        let mut image = vec![];
        rasterize(&grid, 2, 2, 101, 101, true, &mut image).unwrap();
        for (i, p) in image.chunks_exact(4).enumerate() {
            let near = |x: u8, f: f32| (x as f32 - f).abs() < 0.51;
            assert!(near(p[1], 255. * ((i % 101) as f32 + 0.5) / 101.));
            assert!(near(p[3], 255. * ((i / 101) as f32 + 0.5) / 101.));
        }
    }

    #[test]
    fn off_grid_uses_background_and_malformed_mesh_is_rejected() {
        let mut grid = [
            1., 2., 3., 4., 0.2, 0.2, 8., 0., 0., 255., 0.8, 0.2, 8., 0., 0., 255., 0.2, 0.8, 8.,
            0., 0., 255., 0.8, 0.8, 8., 0., 0., 255.,
        ];
        let mut image = vec![];
        rasterize(&grid, 2, 2, 50, 50, false, &mut image).unwrap();
        assert_eq!(&image[..4], &[1, 2, 3, 4]);
        assert_eq!(&image[5100..5104], &[8, 0, 0, 255]);
        assert!(rasterize(&grid, 3, 2, 50, 50, false, &mut image).is_none());
        assert!(rasterize(&grid, 2, 2, usize::MAX, 50, false, &mut image).is_none());
        grid[4] = f32::NAN;
        assert!(rasterize(&grid, 2, 2, 50, 50, false, &mut image).is_none());
    }
}
