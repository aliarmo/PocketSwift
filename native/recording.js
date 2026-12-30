// User-initiated, video-only capture of the dedicated simulator. Keep file
// paths server-side and issue a one-use, short-lived local download URL.
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

const pending = new Map()
const cleanup = (dir) => rm(dir, { recursive: true, force: true }).catch(() => {})
export async function clearMovies() {
  await Promise.all(Array.from(pending.values(), (item) => item.dispose()))
}
export async function downloadMovie(req, res) {
  const movie = pending.get(req.url)
  if (
    !movie ||
    req.socket.remoteAddress !== '127.0.0.1' ||
    req.headers['sec-fetch-site'] !== 'same-origin'
  )
    return res.writeHead(404).end()
  pending.delete(req.url)
  clearTimeout(movie.timer)
  try {
    res.writeHead(200, {
      'Content-Type': 'video/mp4',
      'Content-Length': movie.size,
      'Content-Disposition': 'attachment; filename="PocketSwift.mp4"',
    })
    await pipeline(createReadStream(movie.path), res)
  } catch {
    res.destroy()
  } finally {
    await movie.dispose()
  }
}

export function recorder(capture, send) {
  let dir, timer
  const notify = (state) => send(JSON.stringify({ recording: state }))
  async function stop(discard = false) {
    if (!dir) return
    clearTimeout(timer)
    const folder = dir
    dir = null
    try {
      const summary = JSON.parse(await capture.stopRecording())
      if (discard) return cleanup(folder)
      const path = join(folder, 'Preview.mp4')
      const { size } = await stat(path)
      if (!summary.frames || !size) throw Error('Recording contained no video frames.')
      const url = '/movies/' + randomUUID()
      const dispose = () => {
        pending.delete(url)
        return cleanup(folder)
      }
      pending.set(url, { path, size, dispose, timer: setTimeout(dispose, 60000).unref() })
      notify({ url, frames: summary.frames, duration: summary.duration })
    } catch (e) {
      await cleanup(folder)
      if (!discard) notify({ error: e.message })
    }
  }
  return {
    async start(rotation) {
      if (dir) return
      try {
        if (!capture.startRecording) throw Error('This capture driver cannot record video.')
        dir = await mkdtemp(join(tmpdir(), 'pocketswift-movie-'))
        await capture.startRecording(join(dir, 'Preview.mp4'), 'h264', 60, rotation, 8000000, false)
        timer = setTimeout(() => stop(), 60000).unref()
        notify({ started: true })
      } catch (e) {
        if (dir) await cleanup(dir)
        dir = null
        notify({ error: e.message })
      }
    },
    stop,
  }
}
