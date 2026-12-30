#sourceLocation(file:"PocketSwift+DragDrop.swift",line:1)
enum DropOperation{case cancel,forbidden,copy,move}
struct DropProposal {let operation:DropOperation}
private var draggedProvider:NSItemProvider?
struct DropInfo{
  let location:CGPoint
  fileprivate let provider:NSItemProvider
  func hasItemsConforming(to types:[UTType])->Bool{
    types.contains{provider.hasItemConformingToTypeIdentifier($0.identifier)}
  }
  func itemProviders(for types:[UTType])->[NSItemProvider]{hasItemsConforming(to:types) ? [provider]:[]}
}
@MainActor @preconcurrency protocol DropDelegate{
  func validateDrop(info:DropInfo)->Bool
  func dropEntered(info:DropInfo)
  func dropUpdated(info:DropInfo)->DropProposal?
  func dropExited(info:DropInfo)
  func performDrop(info:DropInfo)->Bool
}
extension DropDelegate{
  func validateDrop(info:DropInfo)->Bool{true}
  func dropEntered(info:DropInfo){}
  func dropUpdated(info:DropInfo)->DropProposal?{nil}
  func dropExited(info:DropInfo){}
}
private struct ClosureDrop:DropDelegate{
  var target:Binding<Bool>?
  let action:([NSItemProvider],CGPoint)->Bool
  func dropEntered(info:DropInfo){target?.wrappedValue=true}
  func dropExited(info:DropInfo){target?.wrappedValue=false}
  func performDrop(info:DropInfo)->Bool{
    target?.wrappedValue=false
    return action([info.provider],info.location)
  }
}
extension View{
  func onDrag(_ provider:@escaping ()->NSItemProvider,@ViewBuilder preview:()->Group)->PocketElement{
    // The gesture uses the lifted source view as its drag image.
    onDrag(provider)
  }
  func onDrag(_ provider:@escaping ()->NSItemProvider)->PocketElement{
    PocketElement(.effect,"localDrag",self){event in
      if event.phase==26 {draggedProvider=provider()}
      if event.phase==31 {draggedProvider=nil}
    }
  }
  func onDrop(of types:[UTType],delegate:any DropDelegate)->PocketElement{
    PocketElement(.effect,"localDrop",self){event in
      guard let provider=draggedProvider else{return}
      let info=DropInfo(location:CGPoint(x:event.x,y:event.y),provider:provider)
      guard info.hasItemsConforming(to:types),delegate.validateDrop(info:info) else{return}
      switch event.phase{
      case 27:delegate.dropEntered(info:info)
      case 28:_=delegate.dropUpdated(info:info)
      case 29:delegate.dropExited(info:info)
      case 30:
        defer{draggedProvider=nil}
        if let operation=delegate.dropUpdated(info:info)?.operation,operation == .cancel || operation == .forbidden{
          delegate.dropExited(info:info)
        }else{_=delegate.performDrop(info:info)}
      default:break
      }
    }
  }
  func onDrop(of types:[UTType],isTargeted:Binding<Bool>?,perform:@escaping ([NSItemProvider])->Bool)->PocketElement{
    onDrop(of:types,delegate:ClosureDrop(target:isTargeted,action:{items,_ in perform(items)}))
  }
  func onDrop(of types:[UTType],isTargeted:Binding<Bool>?,perform:@escaping ([NSItemProvider],CGPoint)->Bool)->PocketElement{
    onDrop(of:types,delegate:ClosureDrop(target:isTargeted,action:perform))
  }
}
