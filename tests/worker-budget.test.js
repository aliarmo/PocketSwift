import test from 'node:test'
import assert from 'node:assert/strict'
import {workerBudget} from '../web/worker-budget.js'

test('Worker time excludes permission prompts and recovers once from late browser timers',()=>{
  let now=0,deadline,call,failures=0
  const clock={
    performance:{now:()=>now},
    setTimeout(fn,delay){assert.equal(call,undefined);call=fn;deadline=now+delay;return 1},
    clearTimeout(id){assert.equal(id,1);call=undefined},
  }
  const budget=workerBudget(()=>failures++,clock)
  budget.start()
  now=2600
  assert.equal(budget.pause(),4400)
  now+=60000
  budget.resume()
  assert.equal(deadline,now+4400)
  now=deadline
  call()
  assert.equal(failures,1)
  budget.start()
  now+=32000
  call()
  assert.equal(deadline,now+7000)
  assert.equal(failures,1)
  now+=60000
  call()
  assert.equal(failures,2)
  budget.start()
  now+=300000
  assert.equal(budget.pause(),7000)
  assert.equal(call,undefined)
  budget.resume()
  now+=2300
  assert.equal(budget.pause(),4700)
  assert.equal(call,undefined)
})
