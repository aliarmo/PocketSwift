// One budget per Swift event. Synchronous file reads suspend it while
// permission UI is active. A suspended laptop can resume with both an
// expired timer and the worker's reply pending in the browser event loop.
export function workerBudget(expire, clock=globalThis) {
  const limit=7000
  let timer, since, remaining, recovered
  function pause() {
    if(timer===undefined)return remaining
    clock.clearTimeout(timer)
    timer=undefined
    const elapsed=clock.performance.now()-since
    if(!recovered && elapsed>remaining+1500) {
      // Allow exactly one retry on an abnormally late timer. Never extend
      // a normal timeout or repeatedly postpone an unresponsive worker.
      recovered=true
    }else remaining-=elapsed
    return remaining
  }
  function resume() {
    since=clock.performance.now()
    timer=clock.setTimeout(()=>{
      if(pause()>0)resume()
      else expire()
    },remaining)
  }
  return {
    start(){remaining=limit;recovered=false;resume()},
    pause,
    resume,
  }
}
