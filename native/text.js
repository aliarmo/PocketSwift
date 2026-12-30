import { constants } from 'node:fs'
import { open, rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

// The launch-specific endpoints are inside the dedicated app's tmp directory.
// Never fall back to the Mac clipboard. Removing the FIFO names leaves just
// the paired descriptors until the session is closed.
export async function textChannel(marker) {
  const files = []
  const close = () => Promise.allSettled(files.splice(0).map((f) => f.close()))
  async function channel(suffix, mode) {
    const f = await open(marker + suffix, mode | constants.O_NONBLOCK | constants.O_NOFOLLOW)
    files.push(f)
    if (!(await f.stat()).isFIFO()) throw Error('Unrecognized input endpoint.')
    return f
  }
  let writer,
    reader,
    sequence = 0
  try {
    writer = await channel('.input', constants.O_WRONLY)
    reader = await channel('.result', constants.O_RDONLY)
  } catch {
    await close()
    return null
  } finally {
    await Promise.allSettled(['.input', '.result'].map((ext) => rm(marker + ext, { force: true })))
  }
  async function exchange(text, deadline) {
    const packet = Buffer.alloc(4 + 2 + 480)
    const id = ++sequence >>> 0
    packet.writeUInt32LE(id)
    packet.writeUInt16LE(packet.write(text, 6, 'utf8'), 4)
    if ((await writer.write(packet)).bytesWritten !== packet.length)
      throw Error('Input channel is unavailable.')
    const ack = Buffer.alloc(5)
    while (performance.now() < deadline) {
      let bytesRead
      try {
        ;({ bytesRead } = await reader.read(ack, 0, 5, null))
      } catch (e) {
        if (e.code !== 'EAGAIN') throw e
        await delay(text ? 15 : 3)
        continue
      }
      if (!bytesRead) break
      if (bytesRead !== 5 || ack.readUInt32LE() !== id) continue
      return ack[4]
    }
  }
  async function insert(text) {
    if (typeof text !== 'string' || !text.length || Buffer.byteLength(text) > 480)
      throw Error('Choose up to 480 bytes of text.')
    // Cold keyboards can take seconds. Never resend an unconfirmed edit.
    const status = await exchange(text, performance.now() + 12000)
    if (status === 0) throw Error('Tap an editable field on iOS first.')
    if (!status)
      throw Error('iOS has not confirmed insertion. Check the field before trying again.')
  }
  async function settled(landscape) {
    const deadline = performance.now() + 950
    const expected = landscape ? 2 : 1
    let stable = false
    while (performance.now() < deadline && files.length) {
      const status = await exchange('', deadline)
      if (status === undefined) return
      if (status === expected && stable) return
      // The system's touch routing can lag UIKit's rotation completion.
      // Recheck for a stable window before releasing the ordered HID queue.
      stable = status === expected
      await delay(stable ? 135 : 26)
    }
  }
  return { insert, settled, close }
}
