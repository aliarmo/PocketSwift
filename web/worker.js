import { WASI, File, OpenFile, ConsoleStdout } from '@bjorn3/browser_wasi_shim'
let app
self.onmessage = async ({ data }) => {
  try {
    if (typeof data === 'number') return app.tap(data)
    const stdout = ConsoleStdout.lineBuffered((line) => {
      if (line.startsWith('UI:')) self.postMessage({ tree: JSON.parse(line.slice(3)) })
    })
    const wasi = new WASI(
      [],
      [],
      [new OpenFile(new File([])), stdout, ConsoleStdout.lineBuffered(console.warn)],
    )
    const { instance } = await WebAssembly.instantiate(data, {
      wasi_snapshot_preview1: wasi.wasiImport,
    })
    wasi.initialize(instance)
    app = instance.exports
    app.boot()
  } catch (e) {
    self.postMessage({ error: String(e) })
  }
}
