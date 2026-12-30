//! Browser-side geometry and constraint calculations. Each canvas gets its
//! own small instance. No DOM pointers, JS callbacks or allocator exports.
use std::cell::RefCell;
mod layout;

thread_local! {
    static INPUT: RefCell<Vec<f32>> = const {RefCell::new(Vec::new())};
    static OUTPUT: RefCell<Vec<f32>> = const {RefCell::new(Vec::new())};
}

#[no_mangle]
pub extern "C" fn input(len: usize) -> *mut f32 {
    if len > 1024 * 1024 {
        return std::ptr::null_mut();
    }
    INPUT.with_borrow_mut(|v| {
        v.resize(len, 0.);
        v.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn layout(count: usize, width: f32, height: f32) -> *const f32 {
    INPUT.with_borrow(|input| {
        OUTPUT.with_borrow_mut(|out| match layout::solve(count, width, height, input) {
            Some(result) => {
                *out = result;
                out.as_ptr()
            }
            None => std::ptr::null(),
        })
    })
}

mod actions;
mod artwork;
mod geometry;
mod metal;
mod mesh;
mod surface;

mod compare;
mod motion;

mod package;
