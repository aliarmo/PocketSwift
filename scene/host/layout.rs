//! A compact linear system for UIView anchors. The parent is fixed at (0,0).
//! Each child contributes four unknowns, x, y, width and height, in points.
//! Equalities are considered in descending priority order. A lower-priority
//! row that would displace a higher-priority one is discarded.
const EPS: f64 = 1.0e-8;
const MAX_VIEWS: usize = 128;

#[derive(Debug)]
struct Row {
    coefficients: Vec<f64>,
    value: f64,
}

fn anchor(
    id: usize,
    kind: usize,
    factor: f64,
    row: &mut Row,
    width: f32,
    height: f32,
) -> Option<()> {
    if kind == 8 {
        return Some(());
    } // constant
    let (axis, origin, extent) = match kind {
        0 => (0, 1., 0.),  // left
        1 => (0, 1., 1.),  // right
        2 => (1, 1., 0.),  // top
        3 => (1, 1., 1.),  // bottom
        4 => (0, 1., 0.5), // centerX
        5 => (1, 1., 0.5), // centerY
        6 => (0, 0., 1.),  // width
        7 => (1, 0., 1.),  // height
        _ => return None,
    };
    if id == 0 {
        let size = if axis == 0 { width } else { height };
        row.value -= factor * extent * f64::from(size);
    } else {
        let offset = (id - 1).checked_mul(4)?.checked_add(axis)?;
        *row.coefficients.get_mut(offset)? += factor * origin;
        *row.coefficients.get_mut(offset + 2)? += factor * extent;
    }
    Some(())
}

fn equation(c: &[f32], n: usize, w: f32, h: f32) -> Option<Row> {
    let mut row = Row {
        coefficients: vec![0.; n],
        value: c[5] as f64,
    };
    anchor(c[0] as usize, c[1] as usize, 1., &mut row, w, h)?;
    anchor(
        c[2] as usize,
        c[3] as usize,
        -f64::from(c[4]),
        &mut row,
        w,
        h,
    )?;
    Some(row)
}

fn eliminate(rows: &[&[f32]], n: usize, w: f32, h: f32) -> Option<Vec<f64>> {
    let mut basis: Vec<(usize, Row)> = Vec::with_capacity(n);
    for c in rows {
        if basis.len() == n {
            break;
        }
        let mut row = equation(c, n, w, h)?;
        for (index, existing) in &basis {
            let scale = row.coefficients[*index];
            if scale.abs() < EPS {
                continue;
            }
            row.value -= existing.value * scale;
            for (x, y) in row.coefficients.iter_mut().zip(&existing.coefficients) {
                *x -= y * scale;
            }
        }
        let Some((pivot, &scale)) = row
            .coefficients
            .iter()
            .enumerate()
            .filter(|(_, v)| v.abs() > EPS)
            .max_by(|(_, a), (_, b)| a.abs().total_cmp(&b.abs()))
        else {
            continue;
        };
        for x in &mut row.coefficients {
            *x /= scale;
        }
        row.value /= scale;
        basis.push((pivot, row));
    }
    let mut values = vec![0.; n];
    for (i, row) in basis.into_iter().rev() {
        values[i] = row.value
            - row
                .coefficients
                .iter()
                .zip(&values)
                .map(|(a, b)| a * b)
                .sum::<f64>();
    }
    Some(values)
}

pub fn solve(views: usize, width: f32, height: f32, input: &[f32]) -> Option<Vec<f32>> {
    // Records [item, anchor, relative item, relative anchor, multiplier, constant,
    // priority, relation]. Relation is 0 for equality, +1 for >=, -1 for <=.
    if views == 0
        || views > MAX_VIEWS
        || input.len() % 8 != 0
        || input.len() > 8 * 4096
        || !width.is_finite()
        || !height.is_finite()
        || input.iter().any(|v| !v.is_finite())
    {
        return None;
    }
    let n = views * 4;
    let (mut active, mut bounds): (Vec<_>, Vec<_>) =
        input.chunks_exact(8).partition(|c| c[7] == 0.);
    let mut values = Vec::new();
    // Add violated bounds. A cap prevents pathological constraint sets from
    // stalling the UI. Each iteration removes at least one inactive bound.
    for _ in 0..=bounds.len().min(12) {
        active.sort_by(|a, b| b[6].total_cmp(&a[6]));
        values = eliminate(&active, n, width, height)?;
        let mut candidate = None;
        let mut best = (f32::NEG_INFINITY, 0.);
        for (i, c) in bounds.iter().enumerate() {
            let row = equation(c, n, width, height)?;
            let got: f64 = row
                .coefficients
                .iter()
                .zip(&values)
                .map(|(a, b)| a * b)
                .sum();
            let error = (row.value - got) * f64::from(c[7]);
            if error > EPS && (c[6], error) > best {
                best = (c[6], error);
                candidate = Some(i);
            }
        }
        if let Some(i) = candidate {
            active.push(bounds.remove(i))
        } else {
            break;
        }
    }
    let result: Vec<f32> = values.into_iter().map(|v| v as f32).collect();
    result.iter().all(|v| v.is_finite()).then_some(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn align_siblings_and_resolve_soft_size() {
        let rows = [
            [1., 0., 0., 0., 1., 12., 1000., 0.],
            [1., 1., 0., 1., 1., -12., 1000., 0.],
            [1., 2., 0., 2., 1., 20., 1000., 0.],
            [1., 7., 1., 6., 0.5, 0., 1000., 0.],
            [2., 4., 1., 4., 1., 0., 1000., 0.],
            [2., 2., 1., 3., 1., 8., 1000., 0.],
            [2., 6., 0., 8., 0., 30., 250., 0.],
            [2., 6., 0., 8., 0., 80., 999., 1.],
            [2., 7., 0., 8., 0., 22., 1000., 0.],
        ];
        assert_eq!(
            solve(2, 320., 480., rows.as_flattened()).unwrap(),
            [12., 20., 296., 148., 120., 176., 80., 22.]
        );
        assert_eq!(solve(2, 480., 320., rows.as_flattened()).unwrap()[4], 200.);
    }
    #[test]
    fn bound_bad_inputs_and_drop_conflicts() {
        assert!(solve(129, 0., 0., &[]).is_none());
        assert!(solve(1, 0., 0., &[9.; 8]).is_none());
        let rows = [
            [1., 6., 0., 8., 0., 50., 200., 0.],
            [1., 6., 0., 8., 0., 75., 950., 0.],
        ];
        assert_eq!(solve(1, 10., 20., rows.as_flattened()).unwrap()[2], 75.);
    }
}
