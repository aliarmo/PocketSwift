import {spawn} from 'node:child_process'

// Swift, asset and model compilers run as children of preview-build. Give
// each build its own process group so a timeout stops only this invocation
// and does not leave an actool writing into a discarded staging folder.
export function runNativeCompiler(program,args,timeout=120000,cwd){
  return new Promise((resolve,reject)=>{
    const child=spawn(program,args,{detached:true,cwd,stdio:['ignore','pipe','pipe']})
    // Some third-party libraries emit megabytes of warnings. Drain both
    // pipes even after the budget is full and retain the latest diagnostic.
    let warnings='',output='',expired=false
    child.stderr.setEncoding('utf8').on('data',s=>{warnings=(warnings+s).slice(-1024*1024)})
    child.stdout.setEncoding('utf8').on('data',s=>{output=(output+s).slice(-65536)})
    const timer=setTimeout(()=>{
      expired=true
      if(child.pid)try{process.kill(-child.pid,'SIGKILL')}catch(error){
        if(error.code!=='ESRCH')child.kill('SIGKILL')
      }
    },timeout)
    child.once('error',error=>{clearTimeout(timer);reject(error)})
    child.once('close',(code,signal)=>{
      clearTimeout(timer)
      if(expired){
        reject(Error('The iOS build timed out after '+timeout/1000+' seconds. Check the Xcode toolchain and available simulator runtimes, then retry.'))
      }else if(code===0)resolve()
      else{
        const diagnostics=warnings.trim()+(output.trim()?'\n'+output.trim():'')
        const reason=signal?'The iOS build stopped with '+signal:'The iOS build exited with status '+code
        reject(Error((diagnostics.trim()?diagnostics.trim()+'\n':'')+reason+'.'))
      }
    })
  })
}
