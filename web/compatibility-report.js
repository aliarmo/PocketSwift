(() => {
'use strict'
const $=id=>document.getElementById(id)
const data=JSON.parse($('verified').textContent)
$('verified').remove()
const base=new URL(location.href)
const local=location.protocol==='file:'
let zh=(base.searchParams.get('lang')||navigator.language).toLowerCase().startsWith('zh')
let category='target'
const groups=['target','browser','component']
const get=kind=>data.entries.filter(r=>r.kind===kind)
const sizes=groups.map(kind=>get(kind).length)
const featured=['nothingsh/TextEditor','barbaramartina/swiftuicatalog','andreagrandi/sleeve-price','bracketltd/BreadBuddy','bpisano/Weather',
  'apple/sample-food-truck','mecid/swiftui-recipes-app','apple/sample-backyard-birds','insidegui/DocumentBasedSwiftPlaygroundsApp',
  'MuhammadFaheemAkram/ModularHub-iOS','cntrump/Fruta','igorkulman/SwiftUISampleApp','DMLayMan/Ledgerly']
const washes=['#dfe6fc','#d9eee7','#f5e6d9','#e7e0fa','#f5dee6','#daeaf4']
const rank=r=>{const i=featured.indexOf(r.repo);return i<0?featured.length:i}
const create=(tag,text,cls)=>{
  const el=document.createElement(tag)
  if(cls)el.className=cls
  if(text!==undefined)el.textContent=text
  return el
}
const t=(en,cn)=>zh?cn:en
const label=(id,en,cn)=>$(id).textContent=t(en,cn)
const duration=n=>(n/1000).toFixed(2)+t(' s',' 秒')
const number=n=>n.toLocaleString(zh?'zh-CN':'en-US')
const title=r=>r.kind==='component'?r.name:r.repo.split('/')[1]+(r.name?' · '+r.name:'')
const groupName=kind=>({target:t('App targets','应用目标'),browser:t('Browser only','仅浏览器'),component:t('Components','独立组件')})[kind]
function badge(kind){
  const name=kind==='target'?t('SDK build','SDK 已编译'):
    kind==='browser'?t('Browser','浏览器'):t('Preview','组件')
  const b=create('span',name,'status')
  b.prepend(create('i'))
  return b
}
function image(r,large=false){
  const frame=create('div',undefined,large?'full-shot':'shot')
  frame.style.setProperty('--wash',washes[r.index%washes.length])
  const img=create('img')
  img.alt=large?title(r)+t(' in the browser',' 的浏览器截图'):''
  img.loading=large?'eager':'lazy'
  img.decoding='async'
  img.src=r.screenshot
  frame.append(img)
  return frame
}
const dlg=$('detail'),sheet=$('sheet')
function present(){
  if(!dlg.open)dlg.showModal()
  dlg.scrollTop=0
  dlg.querySelector('.close').focus({preventScroll:true})
}
function row(list,caption,value,code){
  if(value==null||value==='')return
  list.append(create('dt',caption),create('dd',String(value),code?'hash':''))
}
function link(text,href){
  const a=create('a',text)
  a.href=href
  a.rel='noopener noreferrer'
  a.target='_blank'
  return a
}
function show(r){
  const box=create('section',undefined,'copy '+r.kind)
  sheet.replaceChildren(image(r,true),box)
  const h=create('h2',title(r))
  h.id='dialog-title'
  box.append(badge(r.kind),h,create('div',r.repo,'owner'))
  if(r.key){
    box.append(create('p','#Preview · '+r.key,'hash'))
    box.append(create('p',t('This is one isolated SwiftUI preview. Imports blocking the full project include ',
      '只验证这个独立 SwiftUI 预览。整应用仍缺少 ')+r.blocked.join(', ')+t('.','。')))
  }else{
    box.append(create('h3',t('Interaction tested','实测操作')),create('p',t(r.scenario,r.scenarioZh)))
  }
  if(r.limitation)box.append(create('h3',t('Apple SDK limitation','Apple SDK 限制')),create('p',t(r.limitation,r.reasonZh)))
  const dl=create('dl')
  row(dl,t('Swift inputs','Swift 输入'),number(r.swift))
  if(r.projectSwift&&r.swift!==r.projectSwift)row(dl,t('App sources','项目自身源码'),number(r.projectSwift))
  if(r.modules?.length)row(dl,t('Modules','模块'),r.modules.join(', '))
  if(r.dependencies?.length)row(dl,t('Source packages','源码依赖'),r.dependencies.join(', '))
  row(dl,t('Browser ready','预览就绪'),duration(r.time))
  row(dl,t('Export check','导出校验'),t('Passed','通过'))
  row(dl,t('Apple SDK','Apple SDK 编译'),r.native?duration(r.native):t('Excluded','未计入'))
  row(dl,t('Revision','提交版本'),r.commit.slice(0,12),true)
  box.append(dl)
  if(r.sourceNote)box.append(create('p',t(r.sourceNote,'公开示例。原始压缩包未附许可证，本报告不分发源码。'),'hint'))
  const actions=create('div',undefined,'actions')
  const origin=local?'http://127.0.0.1:4173':location.origin
  const open=link(t('Open in PocketSwift ↗','在 PocketSwift 中打开 ↗'),origin+'/?repo='+r.repo+'/commit/'+r.commit)
  const source=link(t('GitHub source ↗','GitHub 源码 ↗'),'https://github.com/'+r.repo+'/tree/'+r.commit)
  actions.append(open,source)
  box.append(actions)
  const note=local?t('Start the local server with npm start. This link uses port 4173. ',
    '请先用 npm start 启动本地服务。此链接使用 4173 端口。 '):''
  const how=r.key?t('Import the project, open the compatibility panel and choose '+r.key+'.','导入后打开兼容性面板，选择 '+r.key+'。'):
    t('Confirm Import, choose '+(r.name||'the app')+' if prompted, then press Run.','确认 Import，如需选择目标请选择 '+(r.name||'应用')+'，然后点 Run。')
  box.append(create('p',note+how,'hint'))
  const proof=create('details')
  proof.append(create('summary',t('Source verification','源码校验')))
  for(const [caption,value] of [['ZIP · SHA-256',r.sha256],[t('Target digest','目标摘要'),r.digest]]){
    if(value)proof.append(create('h3',caption),create('p',value,'hash'))
  }
  box.append(proof)
  present()
}
function about(){
  const box=create('section',undefined,'method')
  sheet.replaceChildren(box)
  const h=create('h2',t('How we test','测试方法'))
  h.id='dialog-title'
  box.append(h)
  const section=(name,body)=>box.append(create('h3',name),create('p',body))
  section(t('What passed','通过标准'),t(
    'Each app starts from a ZIP pinned to a public commit. The verifier checks source bytes, drives a specific workflow in Chromium and inspects the Xcode export. The main group also compiles against the iOS Simulator SDK. A successful build does not establish a simulator launch or full API coverage.',
    '每个应用都从固定提交的公开仓库 ZIP 开始。测试核对源码字节，在 Chromium 中执行指定操作，并检查导出的 Xcode 工程。主组还使用 iOS 模拟器 SDK 编译。编译通过不能证明已在模拟器启动或覆盖所有 API。'))
  section(t('Which projects count','如何计数'),t(
    'These are selected, reproducible cases. A repository may ship multiple targets. Browser-only targets and independent previews are counted separately. We do not estimate compatibility with arbitrary repositories from this set.',
    '这是筛选后可复现的样本。一个仓库可以包含多个目标。仅浏览器通过的项目和独立预览分别统计。不能据此估计任意仓库的兼容率。'))
  section(t('Runtime and timing','运行环境和计时'),t(
    'Swift executes as WebAssembly with a Rust scene engine and browser adapters. Tests can use local network fixtures, simulated services and sample records. Browser time runs from Run to ready on the test machine. It can include cached builds, background work and sample setup. Screenshots show the browser at the end of each check.',
    'Swift 以 WebAssembly 运行，使用 Rust 场景引擎和浏览器适配层。测试可使用本地网络响应、模拟服务和样本数据。浏览器耗时从点击 Run 到预览就绪，受缓存、后台任务和样本加载影响。截图记录每次验证结束时的浏览器画面。'))
  section(t('Reproduce on macOS','在 macOS 复现'),t(
    'Use a checkout with Xcode and the project toolchain. The first run can download the pinned archives. Add --offline to reuse them.',
    '需要 Xcode 和项目工具链。首次运行可下载固定版本的压缩包，缓存就绪后可加 --offline 复用。'))
  box.append(create('code','npm run test:projects -- --native-build\nnpm run test:projects -- --browser-only\nnpm run test:components -- --native-build\nnpm run report:compatibility'))
  present()
}
function card(r){
  const c=create('button',undefined,'card '+r.kind)
  c.setAttribute('aria-label',r.repo+(r.name?' '+r.name:''))
  const information=create('div',undefined,'caption'),top=create('div',undefined,'card-top')
  top.append(create('b',r.key?r.repo:r.repo.split('/')[0]),create('span',duration(r.time)))
  const bottom=create('div',undefined,'labels')
  bottom.append(badge(r.kind),create('span',number(r.swift)+' Swift'))
  const h=create('h2',title(r))
  h.title=h.textContent
  information.append(top,h,bottom)
  c.append(image(r),information)
  c.onclick=()=>show(r)
  return c
}
function render(){
  const query=$('query').value.trim().toLowerCase().split(/\s+/)
  const scope=$('scope').value
  const rows=get(category).filter(r=>{
    if(scope==='modules'&&!r.modules?.length)return false
    if(scope==='large'&&r.swift<30)return false
    if(scope==='packages'&&!r.dependencies?.length)return false
    return query.every(word=>r.search.includes(word))
  })
  const by=$('sort').value
  rows.sort((a,b)=>by==='name'?a.repo.localeCompare(b.repo):
    by==='swift'?b.swift-a.swift:by==='time'?a.time-b.time:rank(a)-rank(b))
  $('count').textContent=t(rows.length+' of '+get(category).length,'显示 '+rows.length+' / '+get(category).length+' 项')
  $('results').replaceChildren(...rows.map(card))
  $('empty').hidden=rows.length>0
}
function options(id,items){
  const old=$(id).value
  $(id).replaceChildren(...items.map(([key,name])=>new Option(name,key)))
  if(items.some(([key])=>key===old))$(id).value=old
}
function reset(){
  $('query').value=''
  $('scope').selectedIndex=0
  $('sort').selectedIndex=0
}
function update(){
  document.documentElement.lang=zh?'zh-CN':'en'
  document.title=t('Compatibility','兼容性')+' · PocketSwift'
  label('about','Method','测试方法')
  label('language','中文','English')
  label('headline','SwiftUI in the browser','在浏览器里运行 SwiftUI')
  const rows=get(category),repos=new Set(rows.map(r=>r.repo)).size
  const outlines={
    target:t(rows.length+' app targets across '+repos+' public repositories passed browser interaction, Xcode export and Apple SDK compilation.',
      repos+' 个公开仓库中的 '+rows.length+' 个应用目标通过浏览器交互、Xcode 导出和 Apple SDK 编译。'),
    browser:t(rows.length+' targets passed browser interaction and export. Open a result to see why the original source is outside the SDK group.',
      rows.length+' 个目标通过了浏览器交互和导出。点击卡片查看原版源码未计入 SDK 编译组的原因。'),
    component:t(rows.length+' standalone SwiftUI previews from '+repos+' repositories passed export and Apple SDK compilation. Full apps still require dependencies.',
      repos+' 个仓库的 '+rows.length+' 个独立 SwiftUI 预览通过了导出和 SDK 编译。整应用仍需额外依赖。')
  }
  $('summary').textContent=outlines[category]
  const ms=rows.map(r=>r.time).sort((a,b)=>a-b)
  $('score').textContent=duration((ms[(ms.length-1)>>1]+ms[ms.length>>1])/2)
  label('measure','Median time from Run to ready','Run 到预览就绪的中位耗时')
  $('groups').replaceChildren(...groups.map((g,i)=>{
    const button=create('button',groupName(g))
    button.append(create('span',sizes[i]))
    button.dataset.group=g
    button.setAttribute('aria-pressed',String(g===category))
    button.onclick=()=>{
      category=g
      reset()
      update()
      $('groups').querySelector('[data-group="'+g+'"]').focus({preventScroll:true})
    }
    return button
  }))
  $('query').placeholder=t('Search projects, modules, actions','搜索仓库、模块或实测操作')
  $('query').setAttribute('aria-label',$('query').placeholder)
  $('scope').setAttribute('aria-label',t('Filter','筛选'))
  $('sort').setAttribute('aria-label',t('Sort','排序'))
  const filters=[['all',t('All projects','全部项目')]]
  if(rows.some(r=>r.modules?.length))filters.push(['modules',t('With modules','包含模块')])
  if(rows.some(r=>r.swift>=30))filters.push(['large',t('30+ Swift files','至少 30 个 Swift 文件')])
  if(rows.some(r=>r.dependencies?.length))filters.push(['packages',t('Source packages','包含源码依赖')])
  options('scope',filters)
  options('sort',[['featured',t('Featured','推荐顺序')],['name',t('Repository A–Z','仓库名称')],['swift',t('Most Swift files','Swift 文件最多')],['time',t('Fastest preview','预览最快')]])
  label('scope-note','Select a screenshot for the test, commit and local launch link.','点击截图查看实测记录、提交版本和本机体验入口。')
  $('empty').querySelector('p').textContent=t('No results match these filters.','未找到匹配的结果。')
  label('reset','Reset filters','重置筛选')
  const date=new Date(data.times[groups.indexOf(category)]).toLocaleDateString(zh?'zh-CN':'en-US',{year:'numeric',month:'short',day:'numeric'})
  $('footer').textContent=t('Browser captures · ','浏览器实测截图 · ')+date+t(' · Timings include cache effects.',' · 耗时受缓存影响。')
  label('up','Back to top ↑','回到顶部 ↑')
  dlg.querySelector('.close').setAttribute('aria-label',t('Close','关闭'))
  render()
}
data.entries.forEach((r,i)=>{
  r.index=i
  r.search=[r.repo,r.name,r.key,r.commit,r.scenario,r.scenarioZh,r.limitation,r.reasonZh,
    ...(r.modules||[]),...(r.dependencies||[])].join(' ').toLowerCase()
})
$('language').onclick=()=>{zh=!zh;update()}
$('query').oninput=render
$('scope').onchange=render
$('sort').onchange=render
$('reset').onclick=()=>{reset();render()}
$('about').onclick=about
$('up').onclick=()=>window.scrollTo(0,0)
dlg.querySelector('.close').onclick=()=>dlg.close()
dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()})
update()
})()
