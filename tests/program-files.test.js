import test from 'node:test'
import assert from 'node:assert/strict'
import {wasi} from '@bjorn3/browser_wasi_shim'
import {fileLocks,programFiles,validDocumentName} from '../web/program-files.js'
import {appPreferences} from '../web/preferences.js'
import {adaptIntegerWidth} from '../swift-compat.js'

const open=(dir,name,flags=0)=>dir.path_open(0,name,flags,0n,0n,0)
const create=(dir,name)=>open(dir,name,wasi.OFLAGS_CREAT).fd_obj
const file=(dir,name)=>dir.path_lookup(name,0).inode_obj
const bytes=value=>new TextEncoder().encode(value)

test('Advisory locks follow open handles, release on close and are isolated between workers',()=>{
  const [root]=programFiles().mounts()
  const handles=[create(root,'store.lock'),open(root,'store.lock').fd_obj]
  const lock=fileLocks(handles)
  assert.equal(lock(0,1),0)
  assert.equal(lock(1,1),0)
  assert.equal(lock(1,2|4),wasi.ERRNO_AGAIN)
  assert.equal(lock(1,2),wasi.ERRNO_DEADLK)
  assert.equal(lock(0,8),0)
  assert.equal(lock(1,2),0)
  assert.equal(lock(0,1|4),wasi.ERRNO_AGAIN)
  assert.equal(lock(88,1),wasi.ERRNO_BADF)
  assert.equal(lock(1,15),wasi.ERRNO_INVAL)
  const [other]=programFiles().mounts()
  assert.equal(fileLocks([create(other,'store.lock')])(0,2),0)
  handles[1]=open(root,'store.lock').fd_obj
  assert.equal(lock(0,2|4),0)
  assert.equal(lock(1,2|4),wasi.ERRNO_AGAIN)
})

test('Imported resources cannot be modified through open handles, renames or new links',()=>{
  const files=programFiles()
  const [tmp,inbox,storage,bundle]=files.mounts([['config.json','{"a":3}']])
  const asset=file(bundle,'config.json')
  const handle=open(bundle,'config.json').fd_obj
  assert.equal(handle.fd_write(bytes('abc')).ret,wasi.ERRNO_ROFS)
  assert.equal(handle.fd_filestat_set_size(0n),wasi.ERRNO_ROFS)
  assert.equal(open(bundle,'config.json',wasi.OFLAGS_TRUNC).ret,wasi.ERRNO_ROFS)
  assert.equal(bundle.path_unlink('config.json').ret,wasi.ERRNO_ROFS)
  assert.equal(inbox.path_create_directory('new'),wasi.ERRNO_ROFS)
  assert.equal(storage.path_link('Documents/test',asset,false),wasi.ERRNO_ROFS)
  assert.equal(tmp.path_link('test',asset,false),wasi.ERRNO_ROFS)
  assert.deepEqual(asset.data,bytes('{"a":3}'))
  assert.equal(files.snapshot(),undefined)
  for(const name of ['','.','..','../x','test\\y','file\0','\u202e.pdf','字'.repeat(86),null,4])
    assert.equal(validDocumentName(name),false)
  assert.equal(validDocumentName('数据 2026.csv'),true)
})

test('Document snapshots restore only the importing session, never tmp or an inbox',()=>{
  const prefs=appPreferences('first-import')
  const files=programFiles()
  const [tmp,,storage]=files.mounts([])
  create(tmp,'scratch').fd_write(bytes('tmp'))
  assert.equal(files.snapshot(),undefined)
  const directory=open(storage,'Documents',wasi.OFLAGS_DIRECTORY).fd_obj
  assert.equal(directory.path_create_directory('Empty'),wasi.ERRNO_SUCCESS)
  const handle=create(directory,'new.tmp')
  handle.fd_write(bytes('data'))
  const staged=directory.path_unlink('new.tmp')
  assert.equal(directory.path_link('state.json',staged.inode_obj,true),0)
  assert.equal(handle.fd_pwrite(bytes('!'),4n).nwritten,1)
  assert.equal(handle.fd_allocate(16777216n,1n),wasi.ERRNO_NOSPC)
  prefs.replaceDocuments(files.snapshot())
  assert.equal(files.snapshot(),undefined)
  assert.deepEqual(appPreferences('second-import').documents(),[])
  const after=programFiles()
  const [nextTmp,inbox,next]=after.mounts([],structuredClone(appPreferences('first-import').documents()))
  assert.equal(file(nextTmp,'scratch'),null)
  assert.equal(inbox.dir.contents.size,0)
  assert.deepEqual(file(next,'Documents/state.json').data,bytes('data!'))
  assert.equal(file(next,'Documents/Empty').contents.size,0)
  assert.equal(file(next,'Documents/new.tmp'),null)
  assert.equal(after.snapshot(),undefined)
  assert.equal(next.path_unlink_file('Documents/state.json'),0)
  assert(!after.snapshot().some(([name])=>name.endsWith('state.json')))
})

test('Storage quotas reject huge sparse files and directory churn before serialization',()=>{
  const files=programFiles()
  const [tmp,,storage]=files.mounts([])
  const handle=create(storage,'oversize')
  assert.equal(handle.fd_pwrite(bytes('x'),1n<<45n).ret,wasi.ERRNO_NOSPC)
  assert.equal(handle.fd_filestat_set_size(9n*1024n*1024n),0)
  assert.throws(()=>files.snapshot(),/8 MiB/)
  assert.equal(handle.fd_filestat_set_size(2n),0)
  assert.equal(files.snapshot().at(-1)[1].length,2)
  for(let i=0;i<2048;i++)assert.equal(tmp.path_create_directory(String(i)),wasi.ERRNO_SUCCESS)
  assert.equal(tmp.path_create_directory('extra'),wasi.ERRNO_NOSPC)
})

test('WASI integer widening preserves the literal shift in floating point conversions only',()=>{
  const source=String.raw`let precision = Double(1 << 53)
let other = CGFloat(1_024 << 31)
let untouched = 3 << 2
let negative = Float(1 << -1)
let raw = #"TimeInterval(1 << 44)"#
/* Double(1 << 40) */
let typed = Double(value << 55)`
  const expected=source.replace('Double(1 << 53)','Double(Swift.Int64(1) << 53)')
    .replace('CGFloat(1_024 << 31)','CGFloat(Swift.Int64(1_024) << 31)')
  assert.equal(adaptIntegerWidth(source),expected)
  assert.equal(adaptIntegerWidth(expected),expected)
})

test('Layout products widen word types only inside floating-point modulo expressions',()=>{
  const source=String.raw`let x = Double((i &* 2_654_435_761) % 100000)
let y = CGFloat((word &* 0xABCD) % 99)
let shift = Double(1 << 48)
let fixed = (i &* 4) % 3
let text = "Double((i &* 3) % 9)"
// Double((i &* 4) % 99)`
  const expected=source.replace('(i &* 2','(SwiftUI.pocketLayoutWord(i) &* 2')
    .replace('(word &*','(SwiftUI.pocketLayoutWord(word) &*')
    .replace('Double(1 << 48)','Double(Swift.Int64(1) << 48)')
  assert.equal(adaptIntegerWidth(source),expected)
  assert.equal(adaptIntegerWidth(expected),expected)
  assert.equal(adaptIntegerWidth(source,false),source.replace('Double(1 << 48)','Double(Swift.Int64(1) << 48)'))
})
