import { projectLoader } from './imports.js'
import { zipSync, strToU8 } from 'fflate'
import {activityInfo} from './live-activity.js'
import { projectEntries } from './assets.js'
import { xcodeProject, imageFile } from './project.js'
import {mediaBytes,binaryFile} from './media.js'
import { appTarget } from './swift.js'
import { needsCSQLite, packageManifest } from './modules.js'
import { sqliteSystemFiles } from './system-sqlite.js'

export function download(file, blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export async function exportProject(files, selection) {
  const r = await fetch('/project')
  if (!r.ok) throw Error('Failed to fetch the Xcode project template')
  const archive = xcodeArchive(files, await r.text(), selection)
  download('Pocket.zip', new Blob([archive], { type: 'application/zip' }))
}
export function xcodeArchive(files, template, selection, options = {}) {
  files = appTarget(files, selection)
  const entries = {
    'Pocket/Pocket.xcodeproj/project.pbxproj': strToU8(xcodeProject(template, files)),
  }
  if(files.some(f=>f.activity==='widget'))entries['Pocket/PocketActivities.plist']=strToU8(activityInfo)
  const manifest=packageManifest(files)
  if(manifest) entries['Pocket/PocketLibraries/Package.swift']=strToU8(manifest)
  if(needsCSQLite(files))for(const [name,source] of Object.entries(sqliteSystemFiles))
    entries['Pocket/PocketLibraries/Sources/CSQLite/'+name]=strToU8(source)
  for (const { name, source, module } of projectEntries(files)){
    const dir=module?'Pocket/PocketLibraries/Sources/'+module+'/':'Pocket/'
    entries[dir+name] = imageFile(name)||binaryFile(name)
      ? [mediaBytes(source), { level: 0 }]
      : strToU8(source)
  }
  return zipSync(entries, options)
}


export async function importProject(selection,choose,resolvePackages) {
  const loader = projectLoader(choose,resolvePackages)
  for (const file of selection) {
    const path = file.webkitRelativePath || file.name
    if (!file.webkitRelativePath && file.name.toLowerCase().endsWith('.zip')) {
      await loader.zip(file)
    } else await loader.file(path,file.size,async ()=>new Uint8Array(await file.arrayBuffer()))
  }
  return loader.finish()
}
