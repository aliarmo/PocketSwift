import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from './playground.js'

test('Browser stays available while the simulator prepares', { timeout: 60000 }, async (t) => {
  const { page, origin, ready } = await playground(t)
  // Stand in for a simulator that this machine may not have.
  const launches = []
  await page.route('**/capabilities', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ json: { ...(await response.json()), native: true } })
  })
  await page.route('**/native', (route) => {
    launches.push(route)
  })
  const finish = (route, error) =>
    route.fulfill({ contentType: 'application/x-ndjson', body: JSON.stringify({ error }) + '\n' })
  const loading = page.locator('#iosLoading')
  const pending = page.locator('#native.pending')
  await page.goto(origin + '/?example=Kit')
  await ready()

  await page.click('#native')
  await loading.waitFor()
  await page.waitForFunction(() => /Preparing iOS · \d+s/.test(document.querySelector('#iosStage').textContent))
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await page.click('#web')
  await ready()
  assert.equal(await loading.isVisible(), false)
  assert.equal(await page.getAttribute('#web', 'aria-pressed'), 'true')
  await pending.waitFor()

  // Browser builds keep working and returning joins the same launch.
  await page.click('#restart')
  await ready()
  await page.click('#native')
  await loading.waitFor()
  assert.equal(launches.length, 1)

  // Edited source waits for the first launch, then starts its own.
  await page.click('#web')
  await ready()
  await page.locator('#source').press('End')
  await page.locator('#source').pressSequentially(' ')
  await page.click('#native')
  await page.waitForFunction(() => /Finishing the previous/.test(document.querySelector('#iosStage').textContent))
  assert.equal(launches.length, 1)
  await finish(launches[0], 'Old failure')
  await page.waitForFunction(() => /Preparing iOS/.test(document.querySelector('#iosStage').textContent))
  await page.waitForTimeout(100)
  assert.equal(launches.length, 2)

  // A failure is reported only to someone who waits for it.
  await finish(launches[1], 'New failure')
  await page.locator('#error', { hasText: 'New failure' }).waitFor()
  assert.equal(await loading.isVisible(), false)
  assert.equal(await page.getAttribute('#web', 'aria-pressed'), 'true')
  await page.click('#native')
  await loading.waitFor()
  await page.click('#web')
  await pending.waitFor()
  await finish(launches[2], 'Unseen failure')
  await pending.waitFor({ state: 'detached' })
  assert.equal(await page.locator('#error').isVisible(), false)
})
