import test from 'node:test'
import assert from 'node:assert/strict'
import { playground } from './playground.js'

test(
  'Closet uses three Swift files for segmented selection, saving, dates and local photos',
  { timeout: 100000 },
  async (t) => {
    const { page, ui, origin, see, click, ready } = await playground(t)
    await page.goto(origin + '/?example=Closet')
    await ready()
    await see('陶土与靛蓝')
    const requests = []
    page.on('request', (req) => {
      if (!req.url().startsWith('blob:')) requests.push(req.url())
    })
    await page.context().setOffline(true)
    page.setDefaultTimeout(6000)
    const commute = ui.getByRole('radio', { name: '通勤' })
    await commute.click()
    await see('雾蓝通勤')
    assert.ok(await commute.isChecked())
    await commute.press('ArrowRight')
    await see('海岸慢行')
    assert.ok(await ui.getByRole('radio', { name: '周末' }).isChecked())
    await ui.getByText('换个配色').click()
    await see('周日市集')
    const date = ui.getByLabel('计划穿搭', { exact: true })
    await date.fill('2027-03-31')
    await click('保存')
    await see('已安排')
    await click('收藏搭配')
    await see('已收藏 · 周日市集')
    assert.equal(await date.inputValue(), '2027-03-31')
    await ui.getByRole('button', { name: '取消收藏' }).waitFor()
    await page.click('#restart')
    await ready()
    await see('陶土与靛蓝')
    await click('查看')
    await see('周日市集')
    await click('穿搭日历')
    const panel = ui.getByRole('dialog')
    await panel.getByText('2027 年 3 月 31 日').click()
    await panel.waitFor({ state: 'detached' })
    await see('周日市集')
    assert.equal(await date.inputValue(), '2027-03-31')
    await see('已安排')
    const photo = await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 15
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#567890'
      ctx.fillRect(0, 0, 15, 15)
      return canvas.toDataURL().split(',')[1]
    })
    await ui
      .locator('input[type=file]')
      .setInputFiles({
        name: 'look.png',
        mimeType: 'image/png',
        buffer: Buffer.from(photo, 'base64'),
      })
    const pixel = ui.getByRole('img', { name: 'Selected photo' })
    assert.deepEqual(
      await pixel.evaluate((c) => [...c.getContext('2d').getImageData(2, 2, 1, 1).data]),
      [86, 120, 144, 255],
    )
    await click('取消收藏')
    await commute.click()
    await see('浓缩咖啡')
    await pixel.waitFor({ state: 'detached' })
    await ui.locator('[data-view=canvas] canvas').waitFor()
    assert.equal(await ui.getByText('查看', { exact: true }).count(), 0)
    await click('替换')
    await see('已安排')
    await click('穿搭日历')
    await panel.getByText('浓缩咖啡').waitFor()
    await click('移除 2027 年 3 月 31 日')
    await click('取消')
    await click('移除 2027 年 3 月 31 日')
    await click('移除')
    await see('还没有计划。在搭配页选好日期后，点保存。')
    await click('返回搭配')
    await see('保存')
    assert.deepEqual(requests, [])
  },
)
