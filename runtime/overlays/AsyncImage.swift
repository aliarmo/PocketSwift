#sourceLocation(file:"PocketSwift+AsyncImage.swift",line:1)
enum AsyncImagePhase {
  case empty
  case success(SwiftUI.Image)
  case failure(any Error)
  var image: SwiftUI.Image? {
    if case .success(let image) = self {return image}
    return nil
  }
  var error: (any Error)? {
    if case .failure(let error) = self {return error}
    return nil
  }
}

private enum PreviewImageSession:SwiftUI.EnvironmentKey {
  static let defaultValue=URLSession.shared
}
extension SwiftUI.EnvironmentValues {
  fileprivate var previewImageSession:URLSession{
    get{self[PreviewImageSession.self]}
    set{self[PreviewImageSession.self]=newValue}
  }
}
extension SwiftUI.View{
  func asyncImageURLSession(_ session:URLSession)->some SwiftUI.View{
    environment(\.previewImageSession,session)
  }
}
struct AsyncImage: View {
  @Environment(\.previewImageSession) private var session
  private struct Request: Equatable {
    var resource:URLRequest?
    var scale: Double
    var sessionID:ObjectIdentifier?
  }
  private let request: Request
  private let display: (AsyncImagePhase) -> Group
  @State private var resolved: (Request,AsyncImagePhase)?

  init(url:URL?,scale:Double=1,transaction:SwiftUI.Transaction = .init(),
       @ViewBuilder content:@escaping (AsyncImagePhase)->Group) {
    self.init(request:url.map{URLRequest(url:$0,cachePolicy:.returnCacheDataElseLoad)},scale:scale,transaction:transaction,content:content)
  }
  init(request:URLRequest?,scale:Double=1,transaction:SwiftUI.Transaction = .init(),
       @ViewBuilder content:@escaping (AsyncImagePhase)->Group){
    self.request=Request(resource:request,scale:scale)
    display=content
  }
  init(request:URLRequest?,scale:Double=1){
    self.init(request:request,scale:scale){ phase in
      if let image=phase.image {image}
      else {Color.gray.opacity(0.16)}
    }
  }
  init(request:URLRequest?,scale:Double=1,@ViewBuilder content:@escaping (SwiftUI.Image)->Group,
       @ViewBuilder placeholder:@escaping ()->Group){
    self.init(request:request,scale:scale){ phase in
      if let image=phase.image {content(image)}
      else {placeholder()}
    }
  }
  init(url: URL?,scale: Double=1) {
    self.init(url:url,scale:scale) { phase in
      if let image=phase.image {image}
      else {Color.gray.opacity(0.16)}
    }
  }
  init(url: URL?, scale: Double=1, @ViewBuilder content:@escaping (SwiftUI.Image)->Group,
       @ViewBuilder placeholder:@escaping ()->Group) {
    self.init(url:url,scale:scale) { phase in
      if let image=phase.image {content(image)}
      else {placeholder()}
    }
  }
  var body:some View {
    let request=Request(resource:self.request.resource,scale:self.request.scale,sessionID:ObjectIdentifier(session))
    let session=self.session
    display(resolved?.0==request ? resolved!.1 : .empty).task(id:request) {
      guard let resource=request.resource else {resolved=nil; return}
      do {
        let data=try await PocketImageLoader.read(resource,session:session)
        try _Concurrency.Task.checkCancellation()
        guard let image=UIImage(data:data,scale:request.scale) else {throw URLError(.cannotDecodeContentData)}
        resolved=(request,.success(Image(uiImage:image)))
      } catch {
        if !_Concurrency.Task.isCancelled {resolved=(request,.failure(error))}
      }
    }
  }
}
