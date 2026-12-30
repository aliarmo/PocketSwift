import assert from 'node:assert/strict'

// Exercise the project's real UITextView subclass, toolbar, serializer and
// draft store. No UI helpers or replacement Swift sources are injected.
export async function textEditor({page,ui,field,role,radio,click,ready}){
  const text=field('Start writing…')
  const waitText=expected=>page.waitForFunction(value=>{
    const t=document.querySelector('#screen [role="textbox"][aria-multiline]')
    return t?.textContent===value
  },expected)
  const select=async word=>{
    await text.evaluate((e,word)=>{
      e.focus()
      const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT)
      const selection=e.ownerDocument.getSelection()
      const start=e.textContent.indexOf(word),end=start+word.length
      if(start<0)throw Error('Missing selection '+word)
      let offset=0,found=false
      for(let n=walker.nextNode();n;n=walker.nextNode()){
        const next=offset+n.length
        if(!found&&start<next){selection.collapse(n,start-offset);found=true}
        if(found&&end<=next){selection.extend(n,end-offset);return}
        offset=next
      }
      throw Error('Incomplete selection')
    },word)
    await role('button','Bold').waitFor()
    await page.waitForFunction(word=>getSelection().toString()===word,word)
  }
  const saveAndRestart=async()=>{
    // The app debounces Draft.richtext writes for 500 ms.
    await page.waitForTimeout(810)
    await page.click('#restart')
    await ready()
    await text.waitFor()
  }
  const output=async(md,html)=>{
    await click('Export')
    const dialog=ui.getByRole('dialog')
    await dialog.getByText(md).first().waitFor()
    if(html){
      await radio('HTML')
      await dialog.getByText(html).first().waitFor()
    }
    await click('Done')
    await dialog.waitFor({state:'hidden'})
  }
  const sample=async()=>{
    await text.locator('.text-paragraph[data-layer="3."]').waitFor()
    const content=await text.textContent()
    assert.match(content,/Welcome to TextEditor\nA rich text editor for SwiftUI/)
    assert.equal(await text.locator('[data-layer=""]').count(),7)
    assert.doesNotMatch(content,/1\. Format some text/,'the number is a layer, not part of the document')
    return content
  }
  const original=await sample()
  const title='Harbor 雨后 🌊'
  await text.fill(title)
  await waitText(title)
  await text.press('Enter')
  await page.keyboard.type('- Blue')
  await waitText(title+'\nBlue')
  await text.press('Enter')
  await page.keyboard.type('Green')
  const list=title+'\nBlue\nGreen'
  await waitText(list)
  await output(/- Blue\s+- Green/,/<li>Blue<\/li>\s*<li>Green<\/li>/)
  await select('Green')
  const pressed=role('button','Bold').and(ui.locator('[aria-pressed=true]'))
  await click('Bold')
  await pressed.waitFor()
  await click('Undo')
  await pressed.waitFor({state:'hidden'})
  await click('Redo')
  await pressed.waitFor()
  await click('Add Link')
  await field('https://example.com').fill('https://example.com/tide')
  await click('Save')
  await ui.getByRole('alertdialog').waitFor({state:'hidden'})
  await select('雨后')
  await click('Italic')
  await role('button','Italic').and(ui.locator('[aria-pressed=true]')).waitFor()
  await saveAndRestart()
  await waitText(list)
  await output(/Harbor \*雨后\* 🌊.*\[\*\*Green\*\*\]\(https:\/\/example.com\/tide\)/s,/<em>雨后<\/em>.*<strong>Green<\/strong>/s)
  await select('Blue')
  await click('Insert Image')
  const png=await page.evaluate(()=>{
    const c=document.createElement('canvas')
    c.width=1600
    c.height=900
    const ctx=c.getContext('2d')
    ctx.fillStyle='#154f83'
    ctx.fillRect(0,0,c.width,c.height)
    ctx.fillStyle='#e6ab58'
    ctx.beginPath()
    ctx.arc(1120,450,214,0,Math.PI*2)
    ctx.fill()
    return c.toDataURL().split(',')[1]
  })
  const chooser=page.waitForEvent('filechooser')
  await click('Choose image')
  await (await chooser).setFiles({name:'orbit.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
  const photo=async()=>{
    await waitText(list.replace('Blue','\ufffc'))
    await page.waitForFunction(()=>{
      const c=document.querySelector('#screen [role=textbox] canvas')
      if(!c||!c.width||!c.height)return false
      const ctx=c.getContext('2d')
      return ctx?.getImageData(c.width*.7,c.height*.5,1,1).data[0]>180
    })
    const geometry=await text.locator('canvas').evaluate(c=>{
      const row=c.closest('.text-paragraph')
      const image=c.getBoundingClientRect(),next=row.nextElementSibling.getBoundingClientRect()
      return [c.width/c.height,Math.abs(image.top-row.getBoundingClientRect().top),next.top-image.bottom]
    })
    assert.ok(Math.abs(geometry[0]-16/9)<0.02&&geometry[1]<2&&geometry[2]>=-1,geometry.join(', '))
  }
  await photo()
  await saveAndRestart()
  await photo()
  await output(/!\[\]\(data:image\/png;base64,iVBOR/,/data:image\/png;base64,iVBOR/)
  await click('More')
  await role('menuitem','Restore Sample').click()
  await click('Restore Sample')
  assert.equal(await sample(),original)
  await select('SwiftUI')
  return 'Type a multilingual list, undo and redo, link text, restore a draft and photo, verify Markdown and HTML'
}
