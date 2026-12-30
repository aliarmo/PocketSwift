// A fixed namespace per bundled app and an isolated namespace per imported
// session. No enumeration of unrelated storage. Sandboxed iframes may deny it.
const volatile = new Map()
const sessionFiles=new Map()
export function appPreferences(scope) {
  const key = 'PocketSwift:v1:' + scope
  let values = volatile.get(key)
  if (!values) {
    values = new Map()
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]')
      for (const entry of parsed) {
        if (Array.isArray(entry) && entry.length === 2 && entry.every((s) => typeof s === 'string'))
          values.set(...entry)
      }
    } catch {}
    volatile.set(key, values)
  }
  return {
    documents(){return sessionFiles.get(key)??[]},
    replaceDocuments(entries){
      sessionFiles.delete(key)
      sessionFiles.set(key,entries)
      while(sessionFiles.size>8)sessionFiles.delete(sessionFiles.keys().next().value)
    },
    read() {
      return Array.from(values)
    },
    save(record) {
      if (record.startsWith('-')) {
        values.delete(record.slice(1))
      } else {
      const sep = record.indexOf(':'),
        start = sep + 1,
        end = start + Number(record.slice(0, sep))
      if (!Number.isInteger(end) || end < start || end > record.length) return
      const name = record.slice(start, end)
      if (values.size >= 256 && !values.has(name)) return
      values.set(name, record.slice(end))
      }
      try {
        localStorage.setItem(key, JSON.stringify([...values]))
      } catch {}
    },
  }
}
