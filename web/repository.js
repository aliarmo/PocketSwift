import {validRepository} from './package-pins.js'

// A repository is a user-selected input, never a directive in Swift code or
// a manifest. Dependencies still require separate, exact Package.resolved pins.
const fullCommit=/^[a-f0-9]{40}$/i
const segment=/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/
const help='Use owner/repository or an HTTPS GitHub repository, branch or full commit URL.'
export function parseRepository(source){
  if(typeof source!=='string'||source.length>420)throw Error(help)
  const input=source.trim()
  // Parse the complete grammar before URL normalization. In particular a
  // dot path, escaped slash, userinfo, query or foreign host is never a ref.
  const match=/^(?:https:\/\/github\.com\/)?([^/?#\s]+\/[^/?#\s]+)(?:\/(tree|commit)\/([^/?#\s]+))?\/?$/i.exec(input)
  if(!match)throw Error(help)
  const repo=match[1].replace(/\.git$/i,'')
  if(!validRepository(repo)||/\.git$/i.test(repo))throw Error(help)
  const mode=match[2]?.toLowerCase()
  const ref=match[3]??'HEAD'
  const commit=fullCommit.test(ref)
  if(mode==='commit'&&!commit)throw Error('Paste the full 40-character commit URL.')
  if(!segment.test(ref)||ref.includes('..')||ref.endsWith('.')||/\.lock$/i.test(ref))
    throw Error(help)
  return {repo,ref:commit?ref.toLowerCase():ref,commit}
}
export function repositoryURL(input){
  const {repo,ref}=parseRepository(input)
  return 'https://codeload.github.com/'+repo+'/zip/'+ref
}
export function commitURL(repo,revision){
  if(!validRepository(repo)||typeof revision!=='string'||!fullCommit.test(revision))
    throw Error('The source archive has no complete Git revision.')
  return 'https://github.com/'+repo+'/commit/'+revision.toLowerCase()
}
