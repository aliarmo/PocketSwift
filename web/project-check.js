import {fileLabel} from './project.js'
import {inspectProject} from './compatibility.js'
import {independentPreviews} from './isolated.js'

function node(tag, text, className) {
  const el=document.createElement(tag)
  if(text)el.textContent=text
  if(className)el.className=className
  return el
}
const count=(n,label,plural=label+'s')=>n+' '+(n===1?label:plural)

function candidateList(files,report,launch){
  const choices=independentPreviews(files,report,{infer:true})
  if(!choices.length)return
  const wrap=node('section',null,'isolated')
  wrap.append(node('h4','Independent previews · '+choices.length),
    node('p','Open a #Preview, PreviewProvider or view with no required arguments in a separate draft. PocketSwift compiles its likely dependencies on demand. Your project stays in the project menu.'))
  const select=node('select')
  select.setAttribute('aria-label','Independent preview')
  for(const {file,key,title} of choices){
    const text=title.startsWith(file+' · ')?title:file+' · '+title
    select.add(new Option(text,key))
  }
  const run=node('button','Run preview')
  const label=node('span')
  select.onchange=()=>{
    const choice=choices[select.selectedIndex]
    label.textContent=count(choice.swift,'Swift file')+' · '+count(choice.files.length-choice.swift,'resource')
  }
  select.onchange()
  run.onclick=()=>launch(choices[select.selectedIndex])
  const actions=node('div')
  actions.append(label,run)
  wrap.append(select,actions)
  return wrap
}

export function projectCheck(project,open,preview){
  const button=document.querySelector('#projectCheck')
  const dialog=document.querySelector('#projectDialog')
  const body=document.querySelector('#projectDetails')
  const summary=document.querySelector('#projectSummary')
  const issue=document.querySelector('#projectIssue')
  function update() {
    const files=project()
    if(!files)return
    const report=inspectProject(files)
    const n=report.missing.length
    const multi=files.length>1
    button.hidden=!multi && !n && !report.partial.length
    button.textContent=n?count(n,'import')+' to check':'Project details'
    button.classList.toggle('review',n>0)
    issue.hidden=!n
    if(n){
      const first=report.missing[0]
      issue.querySelector('strong').textContent=(first.known?'Unavailable in browser':'Check dependency')+' · '+first.name
      const loc=first.uses[0]
      issue.querySelector('span').textContent=loc.file+' · Line '+loc.line+(n>1?' · '+(n-1)+' more':'')
    }
    return report
  }
  function details() {
    const report=update()
    if(!report)return
    body.replaceChildren()
    summary.textContent=[count(report.swift,'Swift file'),count(report.modules.length,'library','libraries'),count(report.resources,'resource')].join(' · ')
    const candidates=candidateList(project(),report,choice=>{
      dialog.close()
      preview(choice)
    })
    if(candidates)body.append(candidates)
    if(report.missing.length) {
      body.append(node('h4','Imports to check'))
      const fixes=new Map()
      for(const item of report.missing){
        if(!fixes.has(item.fix))fixes.set(item.fix,[])
        fixes.get(item.fix).push(item)
      }
      for(const [fix,dependencies] of fixes){
        const group=node('section',null,'dependency')
        group.append(node('p',fix))
        for(const {name,uses,known,system} of dependencies){
        const heading=node('div',null,'dependency-heading')
        heading.append(node('strong',name),node('span',known?system?'iOS framework':'External package':'Unresolved'))
        group.append(heading)
        const links=node('div',null,'source-links')
        // A large library can refer to the same module hundreds of times.
        const show=(start=0)=>{
          for(const use of uses.slice(start,start+6)){
            const link=node('button',use.file+' · '+use.line)
            link.title='Open '+use.file+' at line '+use.line
            link.onclick=()=>{
              const file=project().find(f=>fileLabel(f)===use.file)
              dialog.close()
              if(file)open(file,use)
            }
            links.append(link)
          }
          if(uses.length>start+6){
            const more=node('button','+'+(uses.length-start-6)+' more')
            more.onclick=()=>{more.remove();show(start+6)}
            links.append(more)
          }
        }
        show()
        group.append(links)
        }
        body.append(group)
      }
    }
    if(report.modules.length){
      body.append(node('h4','Included Swift modules'),node('p',report.modules.join(' · '),'module-names'))
    }
    if(report.supported.length){
      body.append(node('h4','Recognized imports'),node('p',report.supported.join(' · '),'module-names'))
    }
    if(report.partial.length){
      const list=node('ul')
      for(const note of report.partial)list.append(node('li',note))
      body.append(node('h4','Browser behavior'),list)
    }
    body.append(node('p','This local scan checks imports. Run the project to check its Swift APIs. Package manifests and build scripts are never executed.','check-note'))
    dialog.showModal()
    body.scrollTop=0
  }
  button.onclick=details
  issue.onclick=details
  dialog.querySelector('button').onclick=()=>dialog.close()
  return update
}
