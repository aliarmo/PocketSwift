import test from 'node:test'
import assert from 'node:assert/strict'
import {mapProjection} from '../web/regions.js'

function near(value,target,error=1e-7){
  assert.ok(Math.abs(value-target)<error,value+' differs from '+target)
}

test('Offline maps preserve local scale and wrap annotation coordinates across the dateline',()=>{
  const p=mapProjection(0,179,20,20,400,800)
  near(p.x(-179),240)
  near(p.x(179),200)
  near(p.y(0),400)
  near(400-p.y(.01),p.x(179.01)-200,1e-6)
  const [lat,lon]=p.pan(-40,0)
  near(lat,0)
  near(lon,-179)
})

test('Re-centering a map in either orientation uses the inverse of its marker projection',()=>{
  for(const [w,h] of [[340,730],[820,340],[640,640]]){
    const p=mapProjection(36,-118,24,30,w,h)
    for(const [lat,lon] of [[32,-125],[48,-103],[24,-133]]){
      const x=p.x(lon),y=p.y(lat)
      assert.ok(x>=-1e-8&&x<=w+1e-8&&y>=-1e-8&&y<=h+1e-8)
      const moved=p.pan(w/2-x,h/2-y)
      near(moved[0],lat)
      near(moved[1],lon)
    }
  }
  const polar=mapProjection(89,-179,.001,.001,400,300)
  assert.ok(Number.isFinite(polar.y(90))&&Number.isFinite(polar.x(180)))
})
