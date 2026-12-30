import hljs from 'highlight.js/lib/core'
import swift from 'highlight.js/lib/languages/swift'
import { controlsFor } from './tuning.js'

hljs.registerLanguage('swift', swift)
const highlight = (code) => hljs.highlight(code, { language: 'swift' }).value

// The only unescaped strings in the markup are validated numeric literals
// and line numbers. Keep an entire signed literal together as it changes.
export function highlighted(source, name, mark = false) {
  const html = highlight(source)
  if (!mark || !source.includes('@tune')) return html
  const lines = html.split('\n')
  for (const c of controlsFor([{ name, source }])) {
    const before = source.slice(source.lastIndexOf('\n', c.from - 1) + 1, c.from)
    const after = source.slice(c.to).split('\n', 1)[0]
    lines[c.line - 1] =
      highlight(before) +
      '<span class="hljs-number" data-tune-line="' +
      c.line +
      '">' +
      source.slice(c.from, c.to) +
      '</span>' +
      highlight(after)
  }
  return lines.join('\n')
}
