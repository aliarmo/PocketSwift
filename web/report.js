// No source, live DOM, file paths or device identifiers. Both screenshots
// include the entire frame, including regions excluded from the statistics.
export function comparisonHTML(template, engine, records) {
  const binary = engine.toBase64
    ? engine.toBase64()
    : btoa(Array.from(engine, (n) => String.fromCharCode(n)).join(''))
  const data = records.map(({ name, width, height, full, content, bounds, web, ios, exclude }) => ({
    name,
    width,
    height,
    full,
    content,
    bounds,
    web,
    ios,
    exclude: exclude ?? true,
  }))
  const blocks = { FRAMES: JSON.stringify(data).replaceAll('<', '\\u003c'), RUST: binary }
  return template.replace(/@@(FRAMES|RUST)@@/g, (_, name) => blocks[name])
}
