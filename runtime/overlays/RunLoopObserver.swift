#sourceLocation(file:"PocketSwift+RunLoopObserver.swift",line:1)
typealias CFIndex=Int
let kCFAllocatorDefault:OpaquePointer?=nil
let NSUndoCloseGroupingRunLoopOrdering=350000
struct CFRunLoopActivity:OptionSet{
  let rawValue:UInt
  static let beforeWaiting=Self(rawValue:32)
  static let exit=Self(rawValue:128)
  static let allActivities=Self(rawValue:0x0fffffff)
}
enum CFRunLoopMode{case commonModes,defaultMode}
final class CFRunLoopObserver{
  let activities:CFRunLoopActivity,repeatEvents:Bool,order:Int
  var callback:((CFRunLoopObserver?,CFRunLoopActivity)->Void)?
  init(_ flags:UInt,_ repeats:Bool,_ order:Int,_ callback:@escaping(CFRunLoopObserver?,CFRunLoopActivity)->Void){
    activities=CFRunLoopActivity(rawValue:flags)
    repeatEvents=repeats
    self.order=order
    self.callback=callback
  }
}
final class CFRunLoop{
  fileprivate static let worker=CFRunLoop()
  fileprivate var observations:[CFRunLoopObserver]=[]
  fileprivate func fire(){
    for item in observations where item.activities.contains(.beforeWaiting){
      item.callback?(item,.beforeWaiting)
      if !item.repeatEvents{CFRunLoopObserverInvalidate(item)}
    }
  }
}
func CFRunLoopObserverCreateWithHandler(_ allocator:OpaquePointer?,_ flags:UInt,_ repeats:Bool,
  _ order:CFIndex,_ handler:@escaping (CFRunLoopObserver?,CFRunLoopActivity)->Void)->CFRunLoopObserver{
  CFRunLoopObserver(flags,repeats,order,handler)
}
func CFRunLoopGetMain()->CFRunLoop{.worker}
func CFRunLoopGetCurrent()->CFRunLoop{.worker}
func CFRunLoopAddObserver(_ loop:CFRunLoop,_ observer:CFRunLoopObserver?,_ mode:CFRunLoopMode){
  guard let observer,observer.callback != nil,!loop.observations.contains(where:{$0===observer}) else{return}
  let position=loop.observations.firstIndex{$0.order>observer.order} ?? loop.observations.count
  loop.observations.insert(observer,at:position)
  SwiftUI.beforeWorkerIdle={loop.fire()}
}
func CFRunLoopRemoveObserver(_ loop:CFRunLoop,_ observer:CFRunLoopObserver?,_ mode:CFRunLoopMode){
  loop.observations.removeAll{$0===observer}
  if loop.observations.isEmpty{SwiftUI.beforeWorkerIdle=nil}
}
func CFRunLoopObserverInvalidate(_ observer:CFRunLoopObserver?){
  observer?.callback=nil
  CFRunLoopRemoveObserver(.worker,observer,.commonModes)
}
