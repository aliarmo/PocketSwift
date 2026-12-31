import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { chromium } from 'playwright-core'
import { playground } from './playground.js'

const apps = JSON.parse(await readFile('examples/Agent/apps.json', 'utf8'))
const names = apps.flatMap(({ id, english }) => (english ? [id, id + 'English'] : [id]))

test('Every app made with Agent is listed and its English version is complete', async () => {
  const folders = (await readdir('examples/Agent', { withFileTypes: true })).filter((x) => x.isDirectory())
  assert.deepEqual(folders.map((x) => x.name).sort(), [...names].sort())
  const page = await readFile('web/index.html', 'utf8')
  for (const name of names) {
    assert.ok(page.includes('value="' + name + '"'), name)
    if (!name.endsWith('English')) continue
    for (const file of await readdir('examples/Agent/' + name))
      assert.doesNotMatch(await readFile('examples/Agent/' + name + '/' + file, 'utf8'), /\p{Script=Han}/u)
  }
})

test('Apps made with Agent open from the example menu', { timeout: 90000 }, async (t) => {
  const { page, ui, origin, ready } = await playground(t)
  await page.goto(origin + '/?example=HabitsEnglish')
  await ready()
  await ui.getByText('Drink 8 glasses', { exact: true }).first().waitFor()
  // A stepper label takes the space its buttons leave, so words stay whole.
  await page.selectOption('#example', 'WorkoutsEnglish')
  await ui.getByText('Add workout', { exact: true }).last().click()
  const lines = await ui.getByText('300 kcal', { exact: true }).evaluate((el) => el.getClientRects().length)
  assert.equal(lines, 1)
  await page.selectOption('#example', 'Todo')
  await ui.getByText('没有待办事项', { exact: true }).first().waitFor()
  assert.equal((await page.request.get(origin + '/examples/apps.json')).status(), 404)
})

test('An offline export extends the page background behind the bars', { timeout: 90000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'pocket-background-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const html = join(folder, 'Habits.html')
  await promisify(execFile)(process.execPath, ['offline.js', 'examples/Agent/Habits', html], {
    env: { ...process.env, ORIGIN: '' },
  })
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  await page.goto(pathToFileURL(html).href)
  await page.locator('#screen').getByText('今日打卡', { exact: true }).waitFor()
  const top = await page.evaluate(() =>
    Math.min(
      ...[...document.querySelectorAll('#screen [data-view=safeArea]')]
        .filter((el) => el.offsetWidth)
        .map((el) => el.getBoundingClientRect().top - document.querySelector('#screen').getBoundingClientRect().top),
    ),
  )
  assert.ok(Math.abs(top) < 1, 'background starts at ' + top)
})
