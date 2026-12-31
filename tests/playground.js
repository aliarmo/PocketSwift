import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

// Feed a real browser File through the drag/drop handler. Setting a temporary
// file input does not trigger the editor's independent Open button flow.
export async function dropProject(page,file){
  const source=await page.evaluateHandle(()=>{
    const input=document.createElement('input')
    input.type='file'
    input.multiple=true
    input.hidden=true
    document.body.append(input)
    return input
  })
  try{
    await source.setInputFiles(file)
    await source.evaluate(input=>{
      const dataTransfer=new DataTransfer()
      for(const file of input.files)dataTransfer.items.add(file)
      for(const type of ['dragover','drop']){
        document.body.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer}))
        if(type==='dragover' && document.getElementById('dropTarget').hidden) throw Error('Drop target did not activate')
      }
    })
  } finally{
    await source.evaluate(node=>node.remove())
    await source.dispose()
  }
}

export async function playground(t, { native = false, requestOrigins='', sourceCache=true } = {}) {
  const port = 27000 + (process.pid % 10000)
  const origin = 'http://127.0.0.1:' + port
  const server = spawn(process.execPath, ['server.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      ORIGIN: origin,
      POCKET_NATIVE: native ? '1' : '0',
      POCKET_SOURCE_CACHE: sourceCache?'1':'0',
      POCKET_REQUEST_ORIGINS: requestOrigins,
      // Do not depend on an agent installation on this machine.
      POCKET_CLAUDE: process.env.POCKET_CLAUDE || '/nonexistent/claude',
      POCKET_CODEX: process.env.POCKET_CODEX || '/nonexistent/codex',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  await once(server.stdout, 'data')
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1380, height: 960 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  t.after(() => assert.deepEqual(errors, []))
  page.setDefaultTimeout(native ? 300000 : 30000)
  const ui = page.locator('#screen')
  const see = (text) => ui.getByText(text, { exact: true }).waitFor()
  const click = (name) => ui.getByRole('button', { name, exact: true }).click()
  const ready = async () => {
    await page.waitForFunction(
      () =>
        document.querySelector('#status.live') || document.querySelector('#error:not([hidden])'),
    )
    assert.equal(
      await page.locator('#error').isVisible(),
      false,
      (await page.textContent('#error')).slice(0, 800),
    )
  }
  return { page, ui, origin, click, see, ready }
}

// The first valid iOS framebuffer can precede SceneKit's first render.
// Sample only the center of the model, well clear of the Metal color strip.
export function prismMaterial(page, expected) {
  return page.waitForFunction(
    (sign) => {
      const canvas =
        document.querySelector('#glass canvas') ||
        document.querySelector('#screen.simulator canvas')
      if (!canvas || !canvas.width || !canvas.height) return false
      const pixels = canvas
        .getContext('2d')
        .getImageData(
          Math.floor(canvas.width * 0.45),
          Math.floor(canvas.height * 0.31),
          1,
          Math.floor(canvas.height * 0.3),
        ).data
      let colored = 0
      for (let i = 0; i < pixels.length; i += 4)
        if ((pixels[i] - pixels[i + 2]) * sign > 80) colored++
      return colored > canvas.height * 0.018
    },
    expected === 'warm' ? 1 : -1,
    { timeout: 25000, polling: 80 },
  )
}

export async function attachPicture(page) {
  const swift = await readFile('tests/fixtures/Picture.swift', 'utf8')
  await page.fill('#source', swift)
  const photo = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 128
      canvas.height = 128
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#a459ed'
      ctx.fillRect(0, 0, 128, 128)
      return canvas.toDataURL().split(',')[1]
    }),
    'base64',
  )
  await page.click('#addFile')
  await page
    .locator('#attachments')
    .setInputFiles({ name: 'Mark.png', mimeType: 'image/png', buffer: photo })
  await page.getByText('Mark.png · 128 × 128').waitFor()
  return { swift, photo }
}
