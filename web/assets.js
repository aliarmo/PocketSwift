import { imageFile, artworkFile, imageURL, colorFile, catalogKey, assetPath } from './project.js'
import {symbolFile} from './symbol-asset.js'
import {languageOf,languageResource} from './locales.js'
import {dataModelFile} from './data-model.js'

// Normalize exported image sets without trusting the Xcode build manifest.
// Preserve @2x/@3x variants for the regular iOS bundle image loader.
export function assetName(path, variant) {
  const name = path.split('/').at(-1)
  const set = path.match(/(?:^|\/)([^/]+)\.imageset\/[^/]+\.(png|jpe?g|pdf)$/i)
  if (!set) return name
  return (
    set[1] + (variant ?? name.match(/(?:@dark)?(?:@[23]x)?(?=\.[^.]+$)/)?.[0] ?? '') + '.' + set[2]
  )
}
export function imageIndex(files,scale=3,decode=imageURL) {
  const images = new Map()
  const best = new Map()
  for (const f of files) {
    if (!artworkFile(f.name)) continue
    const key=catalogKey(f)
    const stem = key.replace(/\.[^.]*$/, '')
    const name = stem.replace(/@[23]x$/, '')
    const ratio = Number(stem.match(/@(\d)x$/)?.[1] || 1)
    // Do not materialize data URLs for unused scale/appearance variants.
    let url
    const item={ ratio, symbol:symbolFile(f.name), get url(){return url??=decode(f)} }
    images.set(key,item)
    images.set(stem,item)
    const current=best.get(name)?.ratio
    if (!current || (current<scale ? ratio>current : ratio>=scale&&ratio<current)) best.set(name, item)
  }
  for (const [name, item] of best) images.set(name, item)
  return images
}
export function encodeImage(data) {
  if (data.toBase64) return data.toBase64()
  let binary = ''
  for (let offset = 0; offset < data.length; offset += 16384)
    binary += String.fromCharCode(...data.subarray(offset, offset + 16384))
  return btoa(binary)
}

// Use the same image sets for the local compiler and the exported Xcode target.
// A loose PNG can be loaded by UIKit but need not be resolved by SwiftUI.Image.
export function projectEntries(files) {
  const targets=new Map()
  for(const file of files){
    if(!targets.has(file.module)) targets.set(file.module,[])
    targets.get(file.module).push(file)
  }
  return [...targets].flatMap(([module,group])=>targetEntries(group).map(
    entry=>module?{...entry,module}:entry))
}

function targetEntries(files) {
  const output = []
  const sets = new Map()
  const groups = new Set()
  const info = { author: 'xcode', version: 1 }
  for (const file of files) {
    if(file.namespace){
      let folder='Assets.xcassets/'
      for(const part of file.namespace.split('/')){
        folder+=part+'/'
        groups.add(folder)
      }
    }
    if(dataModelFile(file.name)){
      output.push({name:file.name+'/contents',source:file.source})
      continue
    }
    const language=languageOf(file.name)
    if(language){
      output.push({name:languageResource(file.name),source:file.source})
      continue
    }
    if(symbolFile(file.name)){
      const folder='Assets.xcassets/'+assetPath(file)+'/'
      const filename=file.name.replace(/\.symbolset$/,'.svg')
      const symbols=[{filename,idiom:'universal'}]
      output.push({name:folder+'Contents.json',source:JSON.stringify({info,symbols})},
        {name:folder+filename,source:file.source})
      continue
    }
    if(colorFile(file.name)){
      output.push({name:'Assets.xcassets/'+assetPath(file)+'/Contents.json',source:file.source})
      continue
    }
    if (!imageFile(file.name)) {
      output.push(file)
      continue
    }
    const [_, stem, dark, scale = '1'] = file.name.match(/^(.+?)(@dark)?(?:@([23])x)?\.[^.]+$/)
    const folder = 'Assets.xcassets/' + (file.namespace?file.namespace+'/':'') + stem + '.imageset/'
    if (!sets.has(folder)) sets.set(folder, [])
    const appearances = dark ? [{ appearance: 'luminosity', value: 'dark' }] : undefined
    sets
      .get(folder)
      .push({ idiom: 'universal', filename: file.name, scale: file.name.endsWith('.pdf') && !/@[23]x\.pdf$/.test(file.name) ? undefined : scale + 'x', appearances })
    output.push({ ...file, name: folder + file.name })
  }
  if (sets.size || files.some(f=>colorFile(f.name)||symbolFile(f.name)))
    output.push({ name: 'Assets.xcassets/Contents.json', source: JSON.stringify({ info }) })
  for(const folder of groups)
    output.push({name:folder+'Contents.json',source:JSON.stringify({info,properties:{'provides-namespace':true}})})
  for (const [folder, images] of sets)
    output.push({ name: folder + 'Contents.json', source: JSON.stringify({ images, info, ...(images.some(i=>!i.scale) ? {properties:{'preserves-vector-representation':true}} : {}) }) })
  return output
}
