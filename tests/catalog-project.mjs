import assert from 'node:assert/strict'

// Run the unmodified catalog via its own search and list, including pages
// that recreate every source-row UUID when SwiftUI reevaluates the body.
export async function catalog({page,ui,role,click,see}) {
  const entry=name=>role('button',name).first()
  const back=role('button','‹ Back').last()
  const home=entry('Buttons')
  const search=role('textbox','Search examples...')
  await home.waitFor()
  const labels=(await ui.getByRole('button').allTextContents()).map(s=>s.trim()).filter(Boolean)
  assert.equal(new Set(labels).size,55)
  await search.fill('Steppers')
  await home.waitFor({state:'hidden'})
  await click('Steppers')
  await entry('+').click()
  await ui.getByText(/Position: 1\b/).first().waitFor()
  await back.click()
  await click('Clear search')
  await home.waitFor()

  const effects=ui.locator('[data-view=shader] > canvas:not([hidden])')
  for(const name of labels) {
    try {
      await entry(name).click()
      await back.waitFor()
      if(name==='AsyncImage Caching') {
        // No traffic to the URLs from the example, even on subsequent pages.
        await page.locator('dialog.preview-request').getByText('Offline for this run',{exact:true}).click()
      }else if(name==='Tags Cloud') {
        const tags=ui.locator('[data-effect=layoutRoot]').last()
        await tags.waitFor()
        assert.equal(await tags.locator('[data-view=text]').count(),190)
        assert.ok((await tags.boundingBox()).height>400)
      }else if(name==='Advance Graphics') {
        await see('00:30')
        await effects.first().waitFor()
        await page.waitForFunction(()=>document.querySelector('#screen [data-view=shader] img')?.style.visibility==='hidden')
      }else if(name==='Shaders') {
        await effects.nth(10).waitFor()
        // The zoom layer stays disabled until a zero-distance drag starts.
        assert.equal(await effects.count(),11)
        await ui.locator('[data-view=shader]').first().click()
        await effects.nth(11).waitFor()
        await page.waitForFunction(()=>document.querySelectorAll('#screen [data-view=shader] :is(img,[data-view=image])[style*="visibility: hidden"]').length===12)
        assert.ok(await effects.evaluateAll(els=>els.every(c=>c.width>=100&&c.height>=100)))
      }else if(name==='Item-based Alerts') {
        await click('Show Item-based Alert')
        await role('alertdialog','Hello!').waitFor()
        await click('OK')
        await click('Show Item-based Confirmation')
        await entry('Yes, delete').waitFor()
        await click('Cancel')
      }
      assert.ok(!await page.isVisible('#error'),await page.innerText('#error'))
      await back.click()
      await home.waitFor()
    }catch(error){
      throw Error(name+' — '+(await page.innerText('#error')||error.message),{cause:error})
    }
  }
  await ui.locator('[data-view=list]').first().evaluate(el=>el.scrollTop=0)
  return 'Search → stepper → back → browse all 55 sections → place 190 tags → touch a live shader → handle both item dialogs'
}
