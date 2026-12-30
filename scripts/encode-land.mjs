// Optional regeneration only. Normal builds and previews never fetch map data.
// curl -fLO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_land.geojson
// node scripts/encode-land.mjs ne_110m_land.geojson
import {createHash} from 'node:crypto'
import {readFile,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const data=await readFile(process.argv[2])
assert.equal(createHash('sha256').update(data).digest('hex'),'9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9')
const bytes=[]
function write(n){
  let v=(n<<1)^(n>>31)
  while(v>=128){
    bytes.push(v&127|128)
    v>>>=7
  }
  bytes.push(v)
}
for(const {geometry} of JSON.parse(data).features){
  assert.equal(geometry.type,'Polygon')
  for(const ring of geometry.coordinates){
    assert.deepEqual(ring[0],ring.at(-1))
    write(ring.length-1)
    let x=0,y=0
    for(const [lon,lat] of ring.slice(0,-1)){
      const u=Math.round(lon*100),v=Math.round(lat*100)
      write(u-x)
      write(v-y)
      x=u
      y=v
    }
  }
}
const encoded=Buffer.from(bytes).toString('base64')
await writeFile('web/land-data.js',
  '// Natural Earth 1:110m land v5.1.2 (public domain). See scripts/encode-land.mjs.\n'+
  '// https://www.naturalearthdata.com/about/terms-of-use/\n'+
  "export const land='"+encoded+"'\n")
