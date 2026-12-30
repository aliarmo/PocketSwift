// A catalog may mix UIKit references with explicit component overrides.
const references = new Map(Object.entries({
  systemBackgroundColor:[0xffffffff,0x000000ff],
  secondarySystemBackgroundColor:[0xf2f2f7ff,0x1c1c1eff],
  tertiarySystemBackgroundColor:[0xffffffff,0x2c2c2eff],
  systemGroupedBackgroundColor:[0xf2f2f7ff,0x000000ff],
  secondarySystemGroupedBackgroundColor:[0xffffffff,0x1c1c1eff],
  tertiarySystemGroupedBackgroundColor:[0xf2f2f7ff,0x2c2c2eff],
  labelColor:[0x000000ff,0xffffffff],
  secondaryLabelColor:[0x3c3c4399,0xebebf599],
  tertiaryLabelColor:[0x3c3c434d,0xebebf54d],
  separatorColor:[0x3c3c434a,0x54545899],
  systemBlueColor:[0x007affff,0x0a84ffff],
  systemRedColor:[0xff3b30ff,0xff453aff],
  systemGreenColor:[0x34c759ff,0x30d158ff],
  systemOrangeColor:[0xff9500ff,0xff9f0aff],
  systemIndigoColor:[0x5856d6ff,0x5e5ce6ff],
  systemPurpleColor:[0xaf52deff,0xbf5af2ff],
  systemYellowColor:[0xffcc00ff,0xffd60aff],
  systemPinkColor:[0xff2d55ff,0xff375fff],
  systemMintColor:[0x00c7beff,0x63e6e2ff],
  systemCyanColor:[0x32ade6ff,0x64d2ffff],
  systemTealColor:[0x30b0c7ff,0x40c8e0ff],
  systemBrownColor:[0xa2845eff,0xac8e68ff],
  systemGrayColor:[0x8e8e93ff,0x8e8e93ff],
  systemGray2Color:[0xaeaeb2ff,0x636366ff],
  systemGray3Color:[0xc7c7ccff,0x48484aff],
  systemGray4Color:[0xd1d1d6ff,0x3a3a3cff],
  systemGray5Color:[0xe5e5eaff,0x2c2c2eff],
  systemGray6Color:[0xf2f2f7ff,0x1c1c1eff]
}))

// Xcode stores RGB channels either as 0x00…0xFF bytes or normalized floats.
// Convert Display P3 to the scene's sRGB space before rounding or clipping.
function channel(input) {
  if(typeof input === 'string' && /^0x[\da-f]{1,2}$/i.test(input)) return Number(input)/255
  if(typeof input === 'string' && /^[+-]?(?:\d*\.?\d+|\d+\.)$/.test(input)) return Number(input)
  if(Number.isFinite(input)) return input
  throw Error('Invalid color component')
}
function rgba(color) {
  const c = color.components
  let rgb = c.white == null ? [c.red,c.green,c.blue].map(channel) : Array(3).fill(channel(c.white))
  const linear = v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4
  const gamma = v => v <= .0031308 ? v*12.92 : 1.055*v**(1/2.4)-.055
  if(color['color-space']==='display-p3') {
    const [r,g,b]=rgb.map(linear)
    rgb=[1.22494*r-.22494*g, -.042057*r+1.042057*g, -.019638*r-.078636*g+1.098274*b].map(gamma)
  } else if(color['color-space']==='extended-linear-srgb') rgb=rgb.map(gamma)
  return [...rgb,channel(c.alpha??1)].reduce((n,v)=>n*256+Math.round(255*Math.min(1,Math.max(0,v))),0)
}
export function colorVariants(source,name) {
  try{
    const {colors} = JSON.parse(source)
    if(!Array.isArray(colors)) throw Error()
    const chosen = new Map()
    for(const item of colors){
      if(!item?.color || ![undefined,'universal','iphone','ipad'].includes(item.idiom)) continue
      const traits = item.appearances ?? []
      const mode = traits.find(a=>a.appearance==='luminosity')?.value ?? 'any'
      const score = (item.idiom === 'universal' ? 4 : item.idiom === 'iphone' ? 2 : 0) - traits.length
      if(!chosen.has(mode) || chosen.get(mode).score<score){
        const reference=references.get(item.color.reference)
        const pair=reference??(item.color.components ? Array(2).fill(rgba(item.color)):null)
        if(pair) chosen.set(mode,{score,pair})
      }
    }
    const either = chosen.get('any')?.pair
    const day = chosen.get('light')?.pair[0] ?? either?.[0]
    const night = chosen.get('dark')?.pair[1] ?? either?.[1]
    if(day == null && night == null) return null // empty AccentColor placeholder
    return [day ?? night,night ?? day]
  }catch{
    throw Error('Invalid color set '+name+'. Check its Contents.json.')
  }
}
