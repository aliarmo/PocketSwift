// Optional real iOS WebKit smoke test. The simulated iPhone opens a file,
// then receives two actual HID taps via the local iOS preview. No Safari
// history, shared clipboard, public test server or user-owned device needed.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { playground } from './playground.js'

// Injected only into the test web view. Wait for actual Swift output before
// measuring each button, including after mobile layout and scroll changes.
async function probe() {
  const send = (value) => window.webkit.messageHandlers.probe.postMessage(JSON.stringify(value))
  const find = (label) =>
    [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === label)
  const see = (s) => document.querySelector('#screen')?.textContent.includes(s)
  async function wait(test, name) {
    const start = Date.now()
    while (!test()) {
      if (Date.now() - start > 20000)
        throw Error('Waiting for ' + name + ' · ' + document.body.innerText.slice(0, 400))
      await new Promise((r) => requestAnimationFrame(r))
    }
  }
  async function point(label) {
    const button = find(label)
    const box = button.getBoundingClientRect()
    if (box.top < 70 || box.bottom > innerHeight - 42)
      button.scrollIntoView({ block: 'center', behavior: 'instant' })
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const { x, y, width, height } = button.getBoundingClientRect()
    send({
      label,
      x: (x + width / 2) / innerWidth,
      y: (y + height / 2) / innerHeight,
      nav: document.querySelector('#share').getBoundingClientRect().top + scrollY,
      inset: parseFloat(getComputedStyle(document.body).paddingTop),
    })
  }
  try {
    await wait(() => see('7 petals') && find('Pause'), 'first frame')
    await point('Pause')
    await wait(() => find('Play'), 'pause')
    await point('Tidal')
    await wait(() => see('Tidal pool'), 'palette')
    const range = document.querySelector('#tuning input[type=range]')
    range.valueAsNumber++
    range.dispatchEvent(new Event('input', { bubbles: true }))
    await wait(() => see('8 petals'), 'live input')
    document.querySelector('#viewSource').click()
    const code = document.querySelector('#sheet pre').textContent
    send({
      label: 'saved',
      width: innerWidth,
      content: document.documentElement.scrollWidth,
      scheme: location.protocol,
      paused: !!find('Play'),
      literal: /let petals = 8\b/.test(code),
      palette: /let palette = 1\b/.test(code),
    })
  } catch (e) {
    send({ error: String(e) })
  }
}

test(
  'iPhone WebKit file → HID pause → HID palette → Swift literal',
  { timeout: 600000 },
  async (t) => {
    const { page, origin, ready, see } = await playground(t, { native: true })
    assert.equal(
      (await (await fetch(origin + '/capabilities')).json()).native,
      true,
      'Need a dedicated iOS simulator',
    )
    const data = await readFile('dist/play/index.html')
    const path = '/' + randomUUID(),
      events = []
    const server = createServer(async (req, res) => {
      if (req.url !== path) return res.writeHead(404).end()
      if (req.method === 'GET') return res.writeHead(200, { 'Content-Type': 'text/html' }).end(data)
      if (req.method !== 'POST') return res.writeHead(405).end()
      let value = ''
      for await (const chunk of req) {
        value += chunk
        if (value.length > 4096) return res.writeHead(413).end()
      }
      events.push(value)
      res.writeHead(204).end()
    })
    server.listen(0, '127.0.0.1')
    t.after(() => server.close())
    await once(server, 'listening')
    const source = (await readFile('tests/fixtures/EmbeddedPreview.swift', 'utf8'))
      .replace('__LOCAL_URL__', 'http://127.0.0.1:' + server.address().port + path)
      .replace('__PROBE__', () => ('(' + probe.toString() + ')()').replaceAll('\n', '\n        '))
    await page.goto(origin)
    await see('750 ml')
    await page.fill('#source', source)
    await page.click('#native')
    await ready()
    const canvas = page.locator('#screen.simulator canvas')
    for (const label of ['Pause', 'Tidal', 'saved']) {
      const start = performance.now()
      while (!events.length && performance.now() - start < 40000) await delay(35)
      // Give the video stream time to include the corresponding WebKit frame
      // in the saved visual evidence. The checks use the WebKit events.
      await page.waitForTimeout(300)
      const png = await canvas.evaluate((c) => c.toDataURL().split(',')[1])
      await writeFile('dist/ios-web-' + label + '.png', Buffer.from(png, 'base64'))
      assert.ok(events.length, 'No WebKit response for ' + label)
      const event = JSON.parse(events.shift())
      assert.equal(event.error, undefined, event.error)
      assert.equal(event.label, label)
      if (label === 'saved') {
        assert.equal(event.width, event.content)
        assert.equal(event.scheme, 'file:')
        assert.ok(event.paused && event.literal && event.palette, JSON.stringify(event))
        console.log('iOS WebKit', event)
        break
      }
      assert.ok(event.x > 0 && event.y > 0 && event.x < 1 && event.y < 1)
      assert.ok(event.nav >= event.inset, JSON.stringify(event))
      console.log(label, event)
      const rect = await canvas.boundingBox()
      await page.mouse.click(rect.x + rect.width * event.x, rect.y + rect.height * event.y, {
        delay: 55,
      })
    }
    await page.click('#web')
  },
)
