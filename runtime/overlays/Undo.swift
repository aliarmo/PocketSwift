// Save boundaries are the preview's undo groups. Use copy-on-write rows
// and a bounded history so edits do not retain entire old view trees.
extension Notification.Name{
  static let NSUndoManagerDidCloseUndoGroup=Notification.Name("NSUndoManagerDidCloseUndoGroupNotification")
  static let NSUndoManagerDidUndoChange=Notification.Name("NSUndoManagerDidUndoChangeNotification")
  static let NSUndoManagerDidRedoChange=Notification.Name("NSUndoManagerDidRedoChangeNotification")
}
final class UndoManager {
  var groupsByEvent=true
  private var undoSteps=[()->Void]()
  private var redoSteps=[()->Void]()
  private var disabled=0
  private var groups=[[()->Void]]()
  var levelsOfUndo=24
  private(set) var undoActionName=""
  var groupingLevel:Int{groups.count}
  func setActionName(_ name:String){undoActionName=name}
  func registerUndo<T:AnyObject>(withTarget target:T,handler:@escaping(T)->Void){
    record{[weak target] in if let target{handler(target)}}
  }
  func beginUndoGrouping(){groups.append([])}
  func endUndoGrouping(){
    guard let steps=groups.popLast(),!steps.isEmpty else{return}
    record{[weak self] in
      self?.beginUndoGrouping()
      for step in steps.reversed(){step()}
      self?.endUndoGrouping()
    }
  }
  private func changed(_ name:Notification.Name){
    SwiftUI.previewNotifications.send((ObjectIdentifier(NotificationCenter.default),Notification(name:name,object:self)))
  }
  private(set) var isUndoing=false
  private(set) var isRedoing=false
  var canUndo:Bool{!undoSteps.isEmpty}
  var canRedo:Bool{!redoSteps.isEmpty}
  var isUndoRegistrationEnabled:Bool{disabled==0}
  func disableUndoRegistration(){disabled+=1}
  func enableUndoRegistration(){disabled=max(0,disabled-1)}
  func removeAllActions(){undoSteps.removeAll();redoSteps.removeAll()}
  func record(_ action:@escaping ()->Void){
    guard isUndoRegistrationEnabled else{return}
    if !groups.isEmpty{groups[groups.count-1].append(action);return}
    if isUndoing {redoSteps.append(action);return}
    if !isRedoing{redoSteps.removeAll()}
    undoSteps.append(action)
    let limit=levelsOfUndo>0 ? min(256,levelsOfUndo):256
    if undoSteps.count>limit {undoSteps.removeFirst(undoSteps.count-limit)}
    changed(.NSUndoManagerDidCloseUndoGroup)
  }
  func undo(){
    guard !isUndoing,!isRedoing,let step=undoSteps.popLast() else{return}
    isUndoing=true
    step()
    isUndoing=false
    changed(.NSUndoManagerDidUndoChange)
  }
  func redo(){
    guard !isUndoing,!isRedoing,let step=redoSteps.popLast() else{return}
    isRedoing=true
    step()
    isRedoing=false
    changed(.NSUndoManagerDidRedoChange)
  }
}
private enum PocketUndoKey:EnvironmentKey{
  static let defaultValue:UndoManager?=UndoManager()
}
extension EnvironmentValues {
  var undoManager:UndoManager? {
    get{self[PocketUndoKey.self]}
    set{self[PocketUndoKey.self]=newValue}
  }
}
