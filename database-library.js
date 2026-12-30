import {swiftCode} from './web/lex.js'

// GRDB is a portable Swift package. Leave platform checks, public API,
// @inlinable functions and native integer widths to swiftc. Treating these
// files as iOS views selects UIKit, CoreGraphics and Combine branches that
// should not be compiled into the WASI database engine.
export function databaseSources(swift){
  const files=swift.filter(f=>f.module==='GRDB')
  const has=(file,token)=>files.some(f=>f.name===file&&f.source.includes(token))
  return has('Database.swift','sqlite3_')&&has('Export.swift','import CSQLite')&&
    has('DatabaseQueue.swift','DatabaseQueue')&&has('DatabasePool.swift','DatabasePool')?files:[]
}

const dispatch=`@testable import struct SwiftUI.DispatchQueue
@testable import struct SwiftUI.DispatchQoS
@testable import class SwiftUI.DispatchSpecificKey
@testable import class SwiftUI.DispatchSemaphore
@testable import class SwiftUI.DispatchGroup
@testable import enum SwiftUI.Thread
`

export function databaseSource({name,source}){
  const code=swiftCode(source)
  const edits=[]
  for(const match of code.matchAll(/^[ \t]*import[ \t]+(Dispatch|Glibc)\b|^([ \t]*#(?:else)?if[ \t]+!?)os\(Linux\)/gm)){
    edits.push([match.index,match[0].length,match[2]?match[2]+'os(WASI)':match[1]==='Glibc'?'import WASILibc':''])
  }
  if(name==='DatabasePool.swift'||name==='DatabaseQueue.swift'){
    for(const m of code.matchAll(/\bsuspensionObservers\.forEach\(NotificationCenter\.default\.removeObserver\(_:\)\)/g))
      edits.push([m.index,m[0].length,'suspensionObservers.forEach { NotificationCenter.default.removeObserver($0) }'])
    // The WASI VFS is private to one serialized worker. Leave SQLite's
    // default rollback journal in place. An explicitly requested WAL mode
    // still reaches GRDB's own capability check.
    if(name==='DatabasePool.swift'){
      const wal=/case \.default, \.wal:(?=\s*try writer\.sync\s*\{\s*try \$0\.setUpWALMode\(\))/.exec(code)
      if(wal)edits.push([wal.index,wal[0].length,'case .default: break; case .wal:'])
    }
  }
  for(const [start,length,replacement] of edits.sort((a,b)=>b[0]-a[0]))
    source=source.slice(0,start)+replacement+source.slice(start+length)
  return dispatch+'#sourceLocation(file: "'+name+'", line: 1)\n'+source
}
