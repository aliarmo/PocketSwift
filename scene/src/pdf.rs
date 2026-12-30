//! Two small WASM entry points share the bounded object and stream reader.
//! The Worker reads and writes documents. The UI renders catalog artwork.
//! The linker drops the other entry points in each build.
use std::cell::RefCell;
mod pdf_flate;
// The shared reader's text-only helpers have no entry point in this build.
#[cfg_attr(pocket_artwork, allow(dead_code))]
mod pdf_read;
use std::fmt::{self,Write};
const MAX_BYTES:usize=16*1024*1024;
const MAX_LINE:usize=64*1024;
const MAX_PAGES:usize=1024;

// PDF numbers do not accept scientific notation. Keep three decimals for
// coordinates/colors, with a bounded conversion even for non-finite input.
struct Number(f64);
impl fmt::Display for Number{
    fn fmt(&self,f:&mut fmt::Formatter<'_>)->fmt::Result{
        let n=(self.0.clamp(-1_000_000.0,1_000_000.0)*1000.0).round() as i64;
        if n<0 {f.write_char('-')?}
        let value=n.abs();
        write!(f,"{}",value/1000)?;
        if value%1000!=0 {write!(f,".{:03}",value%1000)?}
        Ok(())
    }
}

#[derive(Default)]
struct Pdf{
    width:f64,
    height:f64,
    pages:Vec<String>,
    used:usize,
    failed:bool,
    input:Vec<u8>,
    output:Vec<u8>,
}

fn rgb(color:u32)->String{
    let c=|shift:u32|Number(f64::from((color>>shift)&255)/255.0);
    format!("{} {} {}",c(16),c(8),c(0))
}

impl Pdf{
    fn page(&mut self){
        if self.pages.len()>=MAX_PAGES{self.failed=true;return}
        self.pages.push(String::new());
    }
    fn append(&mut self,commands:&str){
        if self.pages.is_empty(){self.page()}
        if self.failed || self.used+commands.len()>MAX_BYTES {self.failed=true;return}
        self.used+=commands.len();
        self.pages.last_mut().unwrap().push_str(commands);
    }
    fn line(&mut self,x:f64,y:f64,end_x:f64,end_y:f64,width:f64,color:u32){
        self.append(&format!("q {} RG {} w {} {} m {} {} l S Q\n",rgb(color),Number(width),Number(x),Number(self.height-y),Number(end_x),Number(self.height-end_y)))
    }
    fn text(&mut self,rect:[f64;4],size:f64,font:u32,color:u32){
        let [x,y,w,h]=rect;
        if self.failed||w<=0.0||h<=0.0||size<=0.0{return}
        let text=String::from_utf8_lossy(&self.input);
        let mut out=format!("q {} {} {} {} re W n {} rg BT {} TL {} {} Td\n",
            Number(x),Number(self.height-y-h),Number(w),Number(h),rgb(color),
            Number(size*1.2),Number(x),Number(self.height-y-size));
        for (i,line) in text.lines().enumerate(){
            if i>0{out.push_str("T*\n")}
            if i as f64*size*1.2>=h{break}
            let mut previous=None;
            for ch in line.chars(){
                let c=ch as u32;
                let wide=c>255;
                if previous!=Some(wide){
                    if let Some(last)=previous{out.push_str(if last{"> Tj\n"}else{") Tj\n"})}
                    let face=if wide{4}else{font.clamp(1,3)};
                    write!(&mut out,"/F{} {} Tf {}",face,Number(size),if wide{'<'}else{'('}).unwrap();
                    previous=Some(wide);
                }
                match c {
                    0..=31|127..=159=>out.push(' '),
                    40|41|92=>{out.push('\\');out.push(ch)}
                    32..=126=>out.push(ch),
                    160..=255=>write!(&mut out,"\\{c:03o}").unwrap(),
                    256..=65535=>write!(&mut out,"{c:04X}").unwrap(),
                    _=>out.push_str("FFFD"),
                }
            }
            if let Some(last)=previous{out.push_str(if last{"> Tj\n"}else{") Tj\n"})}
        }
        out.push_str("ET Q\n");
        self.append(&out);
    }
    fn finish(&mut self){
        if self.failed{return}
        if self.pages.is_empty(){self.page()}
        let mut doc=String::from("%PDF-1.4\n");
        let mut offsets=Vec::new();
        let mut object=|body:&str|{
            offsets.push(doc.len());
            writeln!(doc,"{} 0 obj\n{body}\nendobj",offsets.len()).unwrap();
        };
        object("<< /Type /Catalog /Pages 2 0 R >>");
        let mut kids=String::new();
        for i in 0..self.pages.len(){write!(kids,"{} 0 R ",8+2*i).unwrap()}
        object(&format!("<< /Type /Pages /Count {} /Kids [{kids}] >>",self.pages.len()));
        for font in ["Helvetica","Helvetica-Bold","Courier"]{
            object(&format!("<< /Type /Font /Subtype /Type1 /BaseFont /{font} /Encoding /WinAnsiEncoding >>"))
        }
        // Standard predefined CJK mapping. No executable content, links,
        // embedded application data or external resources are copied in.
        object("<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /UniGB-UCS2-H /DescendantFonts [7 0 R] >>");
        object("<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 4 >> >>");
        for (i,page) in self.pages.iter().enumerate(){
            object(&format!("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {} {}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents {} 0 R >>",Number(self.width),Number(self.height),9+2*i));
            object(&format!("<< /Length {} >>\nstream\n{page}endstream",page.len()));
        }
        let start=doc.len();
        let count=offsets.len()+1;
        writeln!(doc,"xref\n0 {count}\n0000000000 65535 f ").unwrap();
        for off in offsets{writeln!(doc,"{off:010} 00000 n ").unwrap()}
        writeln!(doc,"trailer\n<< /Size {count} /Root 1 0 R >>\nstartxref\n{start}\n%%EOF").unwrap();
        if doc.len()<=MAX_BYTES{self.output=doc.into_bytes()}
        self.pages.clear()
    }
}

thread_local! {static ACTIVE:RefCell<Pdf>=RefCell::new(Pdf::default());}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn begin(width:f64,height:f64){
    ACTIVE.with(|p|*p.borrow_mut()=Pdf{width,height,..Default::default()})
}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn page(){ACTIVE.with(|p|p.borrow_mut().page())}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn line(x:f64,y:f64,u:f64,v:f64,width:f64,color:u32){
    ACTIVE.with(|p|p.borrow_mut().line(x,y,u,v,width,color))
}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn reserve_text(n:usize)->*mut u8{
    if n>MAX_LINE{return std::ptr::null_mut()}
    ACTIVE.with(|p|{
        let mut pdf=p.borrow_mut();
        pdf.input.resize(n,0);
        pdf.input.as_mut_ptr()
    })
}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn text(x:f64,y:f64,w:f64,h:f64,size:f64,font:u32,color:u32){
    ACTIVE.with(|p|p.borrow_mut().text([x,y,w,h],size,font,color))
}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn finish()->usize{
    ACTIVE.with(|p|{let mut pdf=p.borrow_mut();pdf.finish();pdf.output.len()})
}
#[cfg_attr(not(pocket_artwork), no_mangle)]
pub extern "C" fn bytes()->*const u8{ACTIVE.with(|p|p.borrow().output.as_ptr())}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn escaped_stream_and_exact_object_offsets(){
        let mut p=Pdf{width:612.,height:792.,..Default::default()};
        p.input="Cafe (8) \\ 价格".as_bytes().to_vec();
        p.text([2.,8.,120.,34.],10.,2,0x123456);
        p.page();
        p.line(1.,10.,61.,50.,0.5,0);
        p.finish();
        let doc=String::from_utf8(p.output).unwrap();
        assert!(doc.contains("Cafe \\(8\\) \\\\ "));
        assert!(doc.contains("<4EF7683C>"));
        assert!(doc.contains("/Count 2"));
        assert!(doc.contains("0.500 w 1 782 m 61 742 l"));
        let start:usize=doc.split("startxref\n").nth(1).unwrap().lines().next().unwrap().parse().unwrap();
        assert!(doc[start..].starts_with("xref\n0 12\n"));
        for (i,line) in doc[start..].lines().skip(3).take(11).enumerate(){
            let at:usize=line[..10].parse().unwrap();
            assert!(doc[at..].starts_with(&format!("{} 0 obj\n",i+1)));
        }
    }
    #[test]
    fn bounded_and_finite(){
        assert!(reserve_text(MAX_LINE+1).is_null());
        assert_eq!(format!("{} {}",Number(-0.8),Number(f64::NAN)),"-0.800 0");
        let mut p=Pdf::default();
        for _ in 0..=MAX_PAGES {p.page()}
        p.finish();
        assert!(p.output.is_empty());
    }
}
