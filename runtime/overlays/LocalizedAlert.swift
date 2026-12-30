#sourceLocation(file:"PocketSwift+LocalizedAlert.swift",line:1)
extension View {
  func alert<E:LocalizedError>(isPresented:Binding<Bool>,error:E?,
    @ViewBuilder actions:(E)->Group,@ViewBuilder message:(E)->Group={_ in Group([])})->Group {
    guard let error else{return Group([self])}
    return alert(error.errorDescription ?? error.localizedDescription,isPresented:isPresented){
      actions(error)
    } message:{message(error)}
  }
}
#sourceLocation()
