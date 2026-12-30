//! Horizontal or vertical scan lines from a user-provided bitmap. Decode
//! retail barcodes locally, ignoring unrelated text and background texture.
//! Symbol structures follow GS1 General Specifications, section 5.2.
use std::cell::RefCell;

const WIDTHS: [[u16;4];10] = [
    [3,2,1,1], [2,2,2,1], [2,1,2,2], [1,4,1,1], [1,1,3,2],
    [1,2,3,1], [1,1,1,4], [1,3,1,2], [1,2,1,3], [3,1,1,2],
];
const FIRST: [u8;10] = [0,11,13,14,19,25,28,21,22,26];
const UPC: [u8;10] = [56,52,50,49,44,38,35,42,41,37];

fn check(digits:&[u8]) -> bool {
    digits.iter().rev().enumerate().map(|(i,v)| usize::from(*v) * (1 + (i%2)*2)).sum::<usize>()%10 == 0
}

fn digit(widths:&[u16], allow_even:bool) -> Option<(u8,u8)> {
    let sum: i32 = widths.iter().map(|&n| i32::from(n)).sum();
    if sum < 7 {return None}
    // A digit spans seven modules. Score the run widths in integer units
    // relative to their local scale, accommodating modest perspective.
    let mut best = None;
    let mut score = 2*sum;
    for (value,pattern) in WIDTHS.iter().enumerate() {
        for even in 0..=(allow_even as usize) {
            let mut error=0;
            for i in 0..4 {
                let target=pattern[if even==0{i}else{3-i}];
                let diff=(i32::from(widths[i])*7 - i32::from(target)*sum).abs();
                if 4*diff>3*sum {error=score+1;break}
                error+=diff;
            }
            if error < score {
                best=Some((value as u8,even as u8));
                score=error;
            }else if error==score {best=None;}
        }
    }
    best
}

fn halves(runs:&[u16],dest:&mut [u8],even:bool)->Option<u8>{
    let mut parity=0;
    for (i,out) in dest.iter_mut().enumerate() {
        let (d,p)=digit(runs.get(4*i..4*i+4)?,even)?;
        *out=d;
        parity=parity*2+p;
    }
    Some(parity)
}
fn guard(runs:&[u16])->bool{
    let min=*runs.iter().min().unwrap_or(&0);
    let max=*runs.iter().max().unwrap_or(&0);
    min!=0 && max<=min*2
}
fn retail(runs:&[u16],kind:u32)->Option<[u8;13]> {
    let mut d=[0u8;13];
    let width=if kind==1 {6} else {4};
    let mid=3+width*4;
    let end=mid+5+width*4;
    if !guard(runs.get(mid..mid+5)?)||!guard(runs.get(end..end+3)?) {return None}
    let start=usize::from(width==6);
    let parity=halves(&runs[3..mid],&mut d[start..start+width],width==6)?;
    if width==6 {d[0]=FIRST.iter().position(|&p|p==parity)? as u8;}
    let count=start+2*width;
    halves(&runs[mid+5..end],&mut d[start+width..count],false)?;
    check(&d[..count]).then_some(d)
}
fn upce(runs:&[u16])->Option<[u8;13]> {
    if !guard(runs.get(27..33)?) {return None}
    let mut d=[0u8;13];
    let p=halves(&runs[3..27],&mut d[1..7],true)?;
    let parity=if p>=32 {p} else {d[0]=1;63-p};
    d[7]=UPC.iter().position(|&v|v==parity)? as u8;
    let [n,a,b,c,e,f,k,z,..]=d;
    let full=match k {
        0..=2=>[n,a,b,k,0,0,0,0,c,e,f,z],
        3=>[n,a,b,c,0,0,0,0,0,e,f,z],
        4=>[n,a,b,c,e,0,0,0,0,0,f,z],
        _=>[n,a,b,c,e,f,0,0,0,0,k,z],
    };
    check(&full).then_some(d)
}

const MAX:usize=4096;
#[derive(Default)]
struct Scanner {
    pixels:Vec<u8>,
    runs:Vec<u16>,
    answer:[u8;13],
}
impl Scanner{
    fn scan(&mut self,formats:u32)->u32{
        let mut min=u8::MAX;
        let mut max=0;
        for pixel in self.pixels.chunks_exact_mut(4){
            let light=(u32::from(pixel[0])*77+u32::from(pixel[1])*150+u32::from(pixel[2])*29)>>8;
            let gray=(255-(255-light)*u32::from(pixel[3])/255) as u8;
            pixel[0]=gray;
            min=min.min(gray);
            max=max.max(gray);
        }
        if max.saturating_sub(min)<42 {return 0;}
        let threshold=min+(max-min)/2;
        for flipped in [false,true] {
            self.runs.clear();
            let mut black=false;
            self.runs.push(0);
            for j in 0..self.pixels.len()/4 {
                let i=if flipped {self.pixels.len()-4-j*4} else {j*4};
                let next=self.pixels[i]<=threshold;
                if next!=black {
                    self.runs.push(0);
                    black=next;
                }
                *self.runs.last_mut().unwrap()+=1;
            }
            for pos in (1..self.runs.len().saturating_sub(32)).step_by(2) {
                let runs=&self.runs[pos..];
                if !guard(&runs[..3])||self.runs[pos-1] < runs[0]*2 {continue}
                for (kind,length) in [(1,59),(2,43),(4,33)] {
                    if formats&kind==0||runs.len()<=length||runs[length]<2*runs[length-1]{continue}
                    let digits=if kind==4 {upce(runs)} else {retail(runs,kind)};
                    if let Some(data)=digits {
                        self.answer=data.map(|v|b'0'+v);
                        return kind
                    }
                }
            }
        }
        0
    }
}
thread_local! { static SCANNER:RefCell<Scanner>=RefCell::new(Scanner::default()); }
#[no_mangle]
pub extern "C" fn barcode_pixels(width:usize)->*mut u8{
    if !(51..=MAX).contains(&width){return std::ptr::null_mut()}
    SCANNER.with_borrow_mut(|s|{s.pixels.resize(width*4,0);s.pixels.as_mut_ptr()})
}
#[no_mangle]
pub extern "C" fn barcode_scan(formats:u32)->u32{SCANNER.with_borrow_mut(|s|s.scan(formats))}
#[no_mangle]
pub extern "C" fn barcode_digits()->*const u8{SCANNER.with_borrow(|s|s.answer.as_ptr())}

#[cfg(test)]
mod tests{
    use super::*;
    // Synthetic stripes with independently supplied parity choices.
    fn draw(value:&[u8],parity:&str,short:bool)->Scanner{
        let mut widths=vec![12u16,1,1,1];
        for (i,&n) in value.iter().enumerate(){
            if !short&&i==value.len()/2 {widths.extend([1;5]);}
            let mut w=WIDTHS[(n-b'0') as usize];
            if parity.as_bytes().get(i)==Some(&b'G'){w.reverse();}
            widths.extend(w);
        }
        if short {widths.extend([1;6]);} else {widths.extend([1;3]);}
        widths.push(12);
        let mut scanner=Scanner::default();
        for (i,w) in widths.iter().enumerate(){
            let c=if i%2==0{233}else{24};
            for _ in 0..*w*3 {scanner.pixels.extend([c,c,c,255]);}
        }
        scanner
    }
    #[test]
    fn reads_both_directions_and_validates_digits(){
        let mut a=draw(b"006381333931","LGLLGG",false);
        assert_eq!(a.scan(7),1);
        assert_eq!(&a.answer,b"4006381333931");
        let mut b=draw(b"96385074","LLLL",false);
        b.pixels=b.pixels.chunks_exact(4).rev().flatten().copied().collect();
        assert_eq!(b.scan(7),2);
        assert_eq!(&b.answer[..8],b"96385074");
        assert_eq!(draw(b"96385075","LLLL",false).scan(7),0);
        assert_eq!(draw(b"96385074","LLLL",false).scan(1),0);
        let mut c=draw(b"425261","GLGGLL",true);
        assert_eq!(c.scan(4),4);
        assert_eq!(&c.answer[..8],b"04252614");
        assert_eq!(Scanner::default().scan(7),0);
    }
}
