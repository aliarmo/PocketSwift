#sourceLocation(file:"PocketSwift+Kingfisher.swift",line:1)
// SwiftUI image requests only. The native build compiles the selected
// Kingfisher sources; no third-party cache directory is mounted on WASI.
enum KingfisherError:Error { case emptySource, requestFailed(Error) }
enum CacheType { case none, memory, disk }
struct RetrieveImageResult {
  let image:UIImage
  let cacheType:CacheType
}
struct KFImage:View {
  private struct Request:Equatable {
    let url:URL?
    var policy:URLRequest.CachePolicy = .returnCacheDataElseLoad
  }
  private var request:Request
  private var waiting=Group([Color.clear])
  private var resize=false
  private var mode:Image.TemplateRenderingMode?
  private var failureImage:UIImage?
  private var showAnimation:Animation?
  private var didLoad:((RetrieveImageResult)->Void)?
  private var didFail:((KingfisherError)->Void)?
  private var progress:((Int64,Int64)->Void)?
  @State private var loaded:(Request,UIImage?)?
  init(_ url:URL?){request=Request(url:url)}
  static func url(_ url:URL?)->Self{Self(url)}
  func placeholder(@ViewBuilder _ content:()->Group)->Self{var copy=self;copy.waiting=content();return copy}
  func resizable()->Self{var copy=self;copy.resize=true;return copy}
  func renderingMode(_ value:Image.TemplateRenderingMode?)->Self{var copy=self;copy.mode=value;return copy}
  func onSuccess(perform action:((RetrieveImageResult)->Void)?)->Self{var copy=self;copy.didLoad=action;return copy}
  func onFailure(perform action:((KingfisherError)->Void)?)->Self{var copy=self;copy.didFail=action;return copy}
  func onProgress(perform action:((Int64,Int64)->Void)?)->Self{var copy=self;copy.progress=action;return copy}
  func onFailureImage(_ image:UIImage?)->Self{var copy=self;copy.failureImage=image;return copy}
  func fade(duration:TimeInterval)->Self{var copy=self;copy.showAnimation = .easeIn(duration:duration);return copy}
  func forceRefresh(_ enabled:Bool=true)->Self{
    var copy=self
    copy.request.policy=enabled ? .reloadIgnoringLocalCacheData:.returnCacheDataElseLoad
    return copy
  }
  func onlyFromCache(_ enabled:Bool=true)->Self{
    var copy=self
    copy.request.policy=enabled ? .returnCacheDataDontLoad:.returnCacheDataElseLoad
    return copy
  }
  @ViewBuilder private var image:some View{
    if let loaded,loaded.0==request,let image=loaded.1{
      let content=Image(uiImage:image).renderingMode(mode)
      if resize{content.resizable()}else{content}
    }else{waiting}
  }
  var body:some View{
    image.task(id:request){
      guard let url=request.url else{
        loaded=(request,failureImage)
        didFail?(.emptySource)
        return
      }
      do{
        let memory=request.policy != .reloadIgnoringLocalCacheData &&
          URLCache.shared.cachedResponse(for:URLRequest(url:url)) != nil
        let data=try await PocketImageLoader.read(url,policy:request.policy)
        try _Concurrency.Task.checkCancellation()
        guard let item=UIImage(data:data) else{throw URLError(.cannotDecodeContentData)}
        progress?(Int64(data.count),Int64(data.count))
        withAnimation(memory ? nil:showAnimation){loaded=(request,item)}
        didLoad?(RetrieveImageResult(image:item,cacheType:memory ? .memory:.none))
      }catch{
        if !_Concurrency.Task.isCancelled{loaded=(request,failureImage);didFail?(.requestFailed(error))}
      }
    }
  }
}
