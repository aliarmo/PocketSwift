//! Non-programmable calculator for numeric Foundation expressions.
//! Keep the scratch buffer separate from the current and previous frame.
use std::cell::RefCell;

const MAX_LENGTH: usize = 4096;
thread_local! {
    static INPUT: RefCell<[u8; MAX_LENGTH]> = const { RefCell::new([0; MAX_LENGTH]) };
}

#[no_mangle]
pub extern "C" fn arithmetic_input(length: usize) -> *mut u8 {
    if !(1..=MAX_LENGTH).contains(&length) {
        return std::ptr::null_mut();
    }
    INPUT.with_borrow_mut(|buf| buf.as_mut_ptr())
}

#[no_mangle]
pub extern "C" fn arithmetic_value(length: usize) -> f64 {
    INPUT.with_borrow(|buf| buf.get(..length).and_then(evaluate).unwrap_or(f64::NAN))
}

fn evaluate(bytes: &[u8]) -> Option<f64> {
    let mut parser = Parser { bytes, at: 0 };
    let value = parser.sum(0)?;
    parser.skip_whitespace();
    (parser.at == bytes.len()).then_some(value)
}

struct Parser<'a> {
    bytes: &'a [u8],
    at: usize,
}
impl Parser<'_> {
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.at).copied()
    }

    fn skip_whitespace(&mut self) {
        while self.peek().is_some_and(|b| b.is_ascii_whitespace()) {
            self.at += 1;
        }
    }

    fn sum(&mut self, depth: u8) -> Option<f64> {
        let mut n = self.product(depth)?;
        loop {
            self.skip_whitespace();
            let Some(op @ (b'+' | b'-')) = self.peek() else {
                return Some(n);
            };
            self.at += 1;
            let rhs = self.product(depth)?;
            n = if op == b'+' { n + rhs } else { n - rhs };
            if !n.is_finite() {
                return None;
            }
        }
    }

    fn product(&mut self, depth: u8) -> Option<f64> {
        let mut n = self.factor(depth)?;
        loop {
            self.skip_whitespace();
            let Some(op @ (b'*' | b'/' | b'%')) = self.peek() else {
                return Some(n);
            };
            self.at += 1;
            let rhs = self.factor(depth)?;
            n = match op {
                b'*' => n * rhs,
                b'/' => n / rhs,
                _ => n % rhs,
            };
            if !n.is_finite() {
                return None;
            }
        }
    }

    fn factor(&mut self, depth: u8) -> Option<f64> {
        self.skip_whitespace();
        let mut negative = false;
        while let Some(op @ (b'+' | b'-')) = self.peek() {
            negative ^= op == b'-';
            self.at += 1;
            self.skip_whitespace();
        }
        let n = if self.peek() == Some(b'(') {
            if depth >= 32 {
                return None;
            }
            self.at += 1;
            let value = self.sum(depth + 1)?;
            self.skip_whitespace();
            if self.peek()? != b')' {
                return None;
            }
            self.at += 1;
            value
        } else {
            let start = self.at;
            while matches!(self.peek(), Some(b'0'..=b'9' | b'.')) {
                self.at += 1;
            }
            if matches!(self.peek(), Some(b'e' | b'E')) {
                self.at += 1;
                if matches!(self.peek(), Some(b'+' | b'-')) {
                    self.at += 1;
                }
                while matches!(self.peek(), Some(b'0'..=b'9')) {
                    self.at += 1;
                }
            }
            let digits = std::str::from_utf8(&self.bytes[start..self.at]).ok()?;
            digits.parse::<f64>().ok()?
        };
        n.is_finite().then_some(if negative { -n } else { n })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn honors_associativity_parentheses_fraction_sign_and_precedence() {
        assert_eq!(evaluate(b" 1 + (12.50 - .5) * -2 / 4 "), Some(-5.));
        assert_eq!(evaluate(b"8/4/2"), Some(1.));
        assert_eq!(evaluate(b"-1.2e-2 * -100 + 7%5"), Some(3.2));
        assert_eq!(evaluate(b"2 + 3 * 4 - -5"), Some(19.));
    }

    #[test]
    fn rejects_incomplete_non_numeric_nonfinite_and_unbounded_input() {
        for input in [
            "", " ", ".", "2+", "(1", "1)", "1.2.3", "1e", "2 3", "2(4)", "1/0",
            "0%0", "1e309", "1e308*4-5", "NaN", "sqrt(9)", "@sum", "SELF", "1;2",
        ] {
            assert_eq!(evaluate(input.as_bytes()), None, "{input}");
        }
        let deep = format!("{}1{}", "(".repeat(33), ")".repeat(33));
        assert_eq!(evaluate(deep.as_bytes()), None);
        assert!(arithmetic_input(MAX_LENGTH + 1).is_null());
        assert!(arithmetic_value(MAX_LENGTH + 1).is_nan());
    }
}
