import test from 'node:test'
import assert from 'node:assert/strict'
import {runNativeCompiler} from '../native/compiler.js'

const run=(source,timeout)=>runNativeCompiler(process.execPath,['-e',source],timeout)
test('Native builds drain noisy dependency warnings and preserve final failure diagnostics',async()=>{
  await run('process.stderr.write("warning ".repeat(150000))')
  await assert.rejects(run('process.stdout.write("asset build error");process.exitCode=3'),/asset build error.*status 3/s)
  await assert.rejects(run('process.stderr.write("error: invalid Swift");process.exitCode=1'),/error: invalid Swift/)
})
test('A stalled native child stops with its own group and reports the deadline, not prior warnings',
  {timeout:10000,skip:process.platform==='win32'},async()=>{
    await assert.rejects(run('console.error("warning: source");require("node:child_process").spawn(process.execPath,["-e","setInterval(()=>{},5000)"],{stdio:"inherit"})',500),
      error=>/timed out/.test(error.message)&&!error.message.includes('warning: source'))
  })
