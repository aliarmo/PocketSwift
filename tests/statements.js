import {deflateSync} from 'node:zlib'

export function pdf(contents,filter='/FlateDecode',pages='/MediaBox [0 0 612 792]',page=''){
  let text='%PDF-1.4\n'
  let index='xref\n0 5\n0000000000 65535 f \n'
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] '+pages+' >>',
    '<< /Type /Page /Parent 2 0 R /Contents 4 0 R '+page+' >>',
    '<< /Length '+contents.length+' /Filter '+filter+' >>\nstream\n'+contents.toString('latin1')+'\nendstream'
  ]
  for(const [i,object] of objects.entries()){
    index+=String(text.length).padStart(10,'0')+' 00000 n \n'
    text+=(i+1)+' 0 obj\n'+object+'\nendobj\n'
  }
  return Buffer.from(text+index+'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n'+text.length+'\n%%EOF','latin1')
}


// Column-major operators deliberately put dates, amounts and descriptions
// in different runs. Reading lines in the content stream cannot pair them.
export function statement(){
  return pdf(deflateSync(`q 1 0 0 1 32 620 cm BT /F1 12 Tf 22 TL
    1 0 0 1 0 0 Tm (14/05/2026) Tj (15/05/2026) '
    1 0 0 1 410 0 Tm (350.25) Tj (-19.50) '
    1 0 0 1 132 0 Tm (Tutoring) Tj T* [(Art) -310 (supplies)] TJ
    ET Q`))
}
