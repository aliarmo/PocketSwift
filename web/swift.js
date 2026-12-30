import { validate, MAX_FILES } from './project.js'
import { platformSource } from './platform.js'
import {declaredPreviews,viewKey} from './view-targets.js'

import {blank,swiftCode} from './lex.js'
export {swiftCode}

function closing(code, start, left, right) {
  let depth = 1
  for (let i = start + 1; i < code.length; i++) {
    if (code[i] === left) depth++
    else if (code[i] === right && !--depth) return i
  }
  throw Error('Unclosed ' + left + ' in #Preview')
}

function* previews(source) {
  if (!source.includes('#Preview')) return
  const code = swiftCode(source)
  // Availability belongs to the preview declaration. Leaving an attribute
  // behind can invalidate the file or accidentally gate the next type.
  const macro = /^[ \t]*(?:@(?:available\s*\([^()]*\)|MainActor\b)\s*)*#Preview\b/gm
  let match
  while ((match = macro.exec(code))) {
    const args = macro.lastIndex
    let i = args
    while (/\s/.test(code[i])) i++
    if (code[i] === '(') i = closing(code, i, '(', ')') + 1
    while (/\s/.test(code[i])) i++
    if (code[i] !== '{') continue
    const end = closing(code, i, '{', '}') + 1
    const quoted = /^\s*\(\s*("(?:\\.|[^"\\])*")/.exec(source.slice(args, i))
    let title
    if (quoted)
      try {
        title = JSON.parse(quoted[1])
      } catch {}
    yield { title, from: match.index, to: end, body: source.slice(i + 1, end - 1) }
    macro.lastIndex = end
  }
}

// #Preview is Xcode design-time metadata. Strip it only from the temporary
// WASI compilation. Keep the original file (and any following declarations).
export function withoutPreviews(source) {
  let result = '',
    start = 0
  for (const { from, to } of previews(source)) {
    result += source.slice(start, from) + blank(source.slice(from, to))
    start = to
  }
  return result + source.slice(start)
}

const main = /@(?:main|UIApplicationMain)\b|\bUIApplicationMain\s*\(/
function activeCode(file, modules) {
  const masked = swiftCode(file.source)
  return platformSource(masked,masked,modules)
}
export function findPreviews(files, modules = new Set(files.map(f=>f.module).filter(Boolean))) {
  const choices = []
  for (const file of files) {
    let index = 0
    if (file.module || file.activity==='widget' || !file.name.endsWith('.swift') || !file.source.includes('#Preview')) continue
    const active = file.source.includes('#if') ? activeCode(file,modules) : null
    for (const macro of previews(file.source)) {
      // Keep the original ordinal for saved selections, even when another
      // platform's macro is absent from the iOS picker.
      const key = file.name + ':' + ++index
      if (active && !active.slice(macro.from,macro.to).includes('#Preview')) continue
      choices.push({ ...macro, key, file, title: macro.title || file.name + ' · ' + index })
    }
  }
  return choices
}

export function previewOptions(files,{standalone=false}={}) {
  if (!standalone && !files.some((f) => f.name.endsWith('.swift') && f.source.includes('#Preview'))) return []
  const modules = new Set(files.map(f=>f.module).filter(Boolean))
  const choices = findPreviews(files,modules).map(({ key, title }) => ({
    key,
    title: '#Preview · ' + title,
  }))
  if(standalone){
    for(const file of files){
      if(file.module||file.activity==='widget'||!file.name.endsWith('.swift'))continue
      for(const {key,title} of declaredPreviews(file,activeCode(file,modules)))
        choices.push({key,title})
    }
  }
  if (
    choices.length &&
    files.some((f) => !f.module && f.activity!=='widget' && f.name.endsWith('.swift') && main.test(activeCode(f,modules)))
  ) {
    choices.unshift({ key: '', title: 'App entry' })
  }
  return choices
}

// Xcode lifts @Previewable properties from the preview body to a view.
// Do so for single-line stored properties in the temporary launcher only.
function launcher(name, view) {
  let content = ''
  if (view.includes('@Previewable')) {
    const properties = []
    let body = '',
      last = 0
    const masked = swiftCode(view)
    for (const match of masked.matchAll(/^[ \t]*@Previewable[ \t]+(?=@)[^\r\n]*/gm)) {
      const end = match.index + match[0].length
      const field = view.slice(match.index, end).replace(/^[ \t]*@Previewable[ \t]+/, '')
      properties.push('    ' + field)
      body += view.slice(last, match.index)
      last = end
    }
    if (properties.length) {
      body += view.slice(last)
      content =
        '\nprivate struct ' +
        name +
        'Content: View {\n' +
        properties.join('\n') +
        '\n    var body: some View {\n' +
        body +
        '\n    }\n}\n'
      view = '            ' + name + 'Content()'
    }
  }
  return (
    content +
    '\n@main\nstruct ' +
    name +
    ': App {\n    var body: some Scene {\n        WindowGroup {\n' +
    view +
    '\n        }\n    }\n}\n'
  )
}

// A standalone preview can reference a file-private view, a helper, or a
// locally imported framework. Such a launcher needs the same Swift file.
function needsFileScope(owner, expression) {
  if (/^\s*import\s+(?!SwiftUI\b)/m.test(owner)) return true
  const references = new Set(expression.match(/[\p{L}_][\p{L}\p{N}_]*/gu))
  const declarations =
    /\b(?:fileprivate|private)\s+(?:(?:final|static|class|lazy|indirect)\s+)*(?:class|struct|enum|actor|typealias|func|let|var)\s+([\p{L}_][\p{L}\p{N}_]*)/gu
  for (const match of owner.matchAll(declarations)) {
    if (references.has(match[1])) return true
  }
  return false
}

// Building an individual component must never run the normal App initializer.
// Only working copies lose their original entry point. Xcode exports keep
// the original App and every macro, or add one launcher to standalone views.
export function appTarget(files, selection = '', { forPreview = false, artworkReferences=false } = {}) {
  const swift = validate(files,{artworkReferences}).filter((f) => !f.module && f.activity!=='widget' && f.name.endsWith('.swift'))
  const modules = new Set(files.map(f=>f.module).filter(Boolean))
  const code = swift.map((f) => {
    const masked=swiftCode(f.source)
    return forPreview ? platformSource(masked,masked,modules) : masked
  })
  const hasApp = code.some((s) => main.test(s))
  if (hasApp && (!selection || !forPreview)) return files
  const choices = findPreviews(swift,modules)
  if(viewKey.test(selection)){
    for(const [index,file] of swift.entries()){
      if(selection.startsWith(file.name+':'))
        choices.push(...declaredPreviews(file,forPreview?code[index]:activeCode(file,modules)))
    }
  }
  const preview = selection
    ? /^\d+$/.test(selection)
      ? choices[Number(selection) - 1]
      : choices.find((c) => c.key === selection)
    : choices[0]
  if (selection && !preview)
    throw Error('Choose an existing #Preview by index (starting at 1), filename:index or a view listed in Project details.')
  const views = code.flatMap((s, i) =>
    Array.from(
      s.matchAll(/\bstruct\s+([\p{L}_][\p{L}\p{N}_]*)\s*:\s*(?:SwiftUI\.)?View\b/gu),
      (m) => ({ name: m[1], file: swift[i] }),
    ),
  )
  const root = views.find((v) => v.name === 'ContentView') ?? (views.length === 1 ? views[0] : null)
  if (!preview && !root) return files
  let name = 'PocketLauncher'
  let suffix = 0
  while (
    files.some((f) => f.name.toLowerCase() === name.toLowerCase() + '.swift') ||
    code.some((s) => s.includes(name))
  )
    name = 'PocketLauncher' + ++suffix
  const owner = preview?.file ?? root.file
  const expression = preview?.body ?? '            ' + root.name + '()'
  const entry = launcher(name, expression)
  if (!forPreview && files.length < MAX_FILES && !needsFileScope(code[swift.indexOf(owner)], expression)) {
    const launcher={name:name+'.swift',source:'import SwiftUI\n'+entry}
    if(owner.minimumIOS)launcher.minimumIOS=owner.minimumIOS
    if(owner.mainActor)launcher.mainActor=true
    if(owner.swift6)launcher.swift6=true
    return validate([...files,launcher],{artworkReferences})
  }
  // Keep fileprivate and private declarations visible to a local component.
  return validate(
    files.map((file) => {
      if (file.module || file.activity==='widget' || !file.name.endsWith('.swift')) return file
      let source = file.source
      const masked = code[swift.indexOf(file)]
      if (hasApp) {
        for (const match of masked.matchAll(/@(?:main|UIApplicationMain)\b/g)) {
          source =
            source.slice(0, match.index) +
            blank(match[0]) +
            source.slice(match.index + match[0].length)
        }
      }
      if (file === owner) source += '\nimport SwiftUI\n' + entry
      return { ...file, source }
    }),
    {artworkReferences},
  )
}
