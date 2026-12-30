import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { playground } from './playground.js'

test(
  'inspect before launching a local offline ZIP, isolate it, and restart without a network',
  { timeout: 120000 },
  async (t) => {
    const { page, origin, click, see } = await playground(t)
    await page.goto(origin)
    await see('750 ml')
    await click('+ Add 250 ml')
    await see('1000 ml')
    const html = page.waitForEvent('download')
    await page.click('#offline')
    const bytes = await readFile(await (await html).path())
    const wait = page.waitForEvent('download')
    await page.click('#offlineZip')
    const saved = await wait
    assert.equal(saved.suggestedFilename(), 'PocketSwift-Offline.zip')
    const archive = await readFile(await saved.path())
    const entries = unzipSync(archive)
    assert.deepEqual(Object.keys(entries).sort(), ['index.html', 'licenses.txt'])
    assert.ok(bytes.equals(entries['index.html']))
    assert.match(strFromU8(entries['licenses.txt']), /Swift/)
    const outbound = []
    page.on('request', (r) => outbound.push([r.method(), r.url()]))
    await page.click('#import')
    const chooser = page.waitForEvent('filechooser')
    await page.click('#choosePackage')
    await (
      await chooser
    ).setFiles({
      name: 'Tide-Offline.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(archive),
    })
    await page.waitForFunction(() => !document.querySelector('#startPackage').disabled)
    assert.ok(await page.locator('#extractProject').isHidden())
    assert.match(
      await page.innerText('#packageBody'),
      /PocketSwift.*WASM[\s\S]+imports · \d+ namespaces · \d+ exports/,
    )
    assert.equal(await page.locator('#packageViewer iframe').count(), 0)
    const notice = page.waitForEvent('download')
    await page.click('#packageNotices')
    assert.equal(
      await readFile(await (await notice).path(), 'utf8'),
      strFromU8(entries['licenses.txt']),
    )
    await page.click('#startPackage')
    const viewer = page.frameLocator('#packageBody iframe').frameLocator('iframe')
    const device = viewer.locator('#screen')
    await device.getByText('750 ml').waitFor({ timeout: 10000 })
    assert.equal(await device.evaluate(() => self.origin), 'null')
    assert.equal(
      await device.evaluate(() =>
        fetch('/capabilities').then(
          () => true,
          () => false,
        ),
      ),
      false,
    )
    await page.context().setOffline(true)
    await device.getByRole('button', { name: '+ Add 250 ml' }).click()
    await device.getByText('1000 ml').waitFor()
    await viewer.locator('#device').selectOption('Tablet')
    await viewer.locator('#zoom').selectOption('1.25')
    await viewer.locator('#pan').click()
    const viewport = viewer.locator('#canvas')
    const box = await viewport.boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y - 130, { steps: 4 })
    await page.mouse.up()
    const offset = () => viewport.evaluate((e) => e.scrollTop)
    assert.equal(await offset(), 130)
    await viewer.locator('#pan').click()
    await viewer.locator('#restart').click()
    await device.getByText('750 ml').waitFor()
    assert.equal(await offset(), 130)
    assert.equal(await viewer.locator('#device').inputValue(), 'Tablet')
    assert.equal(await page.innerText('#startPackage'), 'Reopen')
    await page.click('#startPackage')
    await viewer.locator('#pan').waitFor({ state: 'hidden', timeout: 10000 })
    await device.getByText('750 ml').waitFor({ timeout: 10000 })
    assert.equal(await viewer.locator('#device').inputValue(), 'iPhone')
    await page.click('#closePackage')
    await see('1000 ml')
    assert.deepEqual(
      outbound.filter(([, url]) => !url.startsWith('blob:')),
      [
        ['GET', origin + '/package-worker.js'],
        ['GET', origin + '/isolated'],
      ],
    )
    await page.context().setOffline(false)
    await page.locator('#openPackage').setInputFiles({
      name: 'Unknown.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<p>Unknown</p>'),
    })
    await page.getByText('Could not open this file.').waitFor()
    assert.ok(await page.isDisabled('#startPackage'))
    assert.equal(await page.locator('#packageViewer iframe').count(), 0)
  },
)
