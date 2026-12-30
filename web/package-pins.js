// Only a public GitHub source checkout at a complete revision can be
// requested. In particular a lockfile never supplies an HTTP endpoint.
export const zipBudget=32*1024*1024
// The app and all checkouts still share one bounded import. The smaller
// budget above applies independently to dependency downloads.
export const archiveBudget=64*1024*1024
// A local File is seekable. Only the central directory, target metadata
// and selected inputs enter WASM. Downloads have an independent byte cap.
export const sourceBudget=256*1024*1024
export const packageLimit=24
export function validRepository(repo){
  return typeof repo==='string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(repo)
    && !/\/\.{1,2}$/.test(repo)
}
export function checkoutName({repo,revision}){
  if(!validRepository(repo)||typeof revision!=='string'||!/^[a-f0-9]{40}$/.test(revision))
    throw Error('Expected a public GitHub owner/repository and a full pinned revision.')
  return repo.split('/')[1]+'-'+revision
}
export function checkoutURL(pin){
  checkoutName(pin)
  return 'https://codeload.github.com/'+pin.repo+'/zip/'+pin.revision
}
