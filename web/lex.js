// Keep offsets and line numbers intact while looking for declarations. Braces,
// @main and #Preview in a string or a nested comment are not declarations.
export function blank(s) {
  return s.replace(/[^\r\n]/g, ' ')
}
export function swiftCode(source) {
  const open = /\/\/|\/\*|(?<!#)#*(?:"""|")/g
  let token,
    start = 0,
    result = ''
  while ((token = open.exec(source))) {
    let end = open.lastIndex
    if (token[0] === '//') {
      end = source.indexOf('\n', end)
      if (end < 0) end = source.length
    } else if (token[0] === '/*') {
      let depth = 1
      while (depth && end < source.length) {
        if (source.startsWith('/*', end)) {
          depth++
          end += 2
        } else if (source.startsWith('*/', end)) {
          depth--
          end += 2
        } else end++
      }
    } else {
      const hashes = token[0].slice(0, token[0].indexOf('"'))
      const delimiter = (token[0].endsWith('"""') ? '"""' : '"') + hashes
      end = token.index + delimiter.length
      while (end < source.length) {
        if (source.startsWith('\\' + hashes, end)) end += hashes.length + 2
        else if (source.startsWith(delimiter, end)) {
          end += delimiter.length
          break
        } else end++
      }
    }
    result += source.slice(start, token.index) + blank(source.slice(token.index, end))
    start = open.lastIndex = end
  }
  return result + source.slice(start)
}
