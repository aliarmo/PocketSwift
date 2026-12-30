#sourceLocation(file:"PocketSwift+ImageLoader.swift",line:1)
// A list can request the same cover from several rows at once. Coalesce
// the pending requests within one worker. Use URLSession for every network
// read so the browser never navigates directly to an imported image URL.
enum PocketImageLoader{
  private struct Key:Hashable {let request:URLRequest,session:ObjectIdentifier}
  private final class Pending {
    let job:_Concurrency.Task<Data,Error>
    private var readers=0
    private var finished=false
    init(_ request:URLRequest,session:URLSession){
      job=_Concurrency.Task{
        let (body,response)=try await session.data(for:request)
        if let http=response as? HTTPURLResponse,!(200...299).contains(http.statusCode){
          throw URLError(.badServerResponse)
        }
        return body
      }
    }
    func join(){readers+=1}
    func leave()->Bool{
      readers-=1
      if readers==0 && !finished{job.cancel()}
      return readers==0
    }
    func complete(){finished=true}
  }
  private static var pending=[Key:Pending]()
  static func read(_ url:URL,policy:URLRequest.CachePolicy = .returnCacheDataElseLoad)async throws->Data{
    try await read(URLRequest(url:url,cachePolicy:policy))
  }
  static func read(_ request:URLRequest,session:URLSession = .shared)async throws->Data{
    try _Concurrency.Task.checkCancellation()
    guard let url=request.url,(request.httpMethod ?? "GET").uppercased()=="GET",request.httpBody==nil
      else{throw URLError(.unsupportedURL)}
    if url.isFileURL{return try Data(contentsOf:url)}
    let policy=request.cachePolicy
    if policy == .returnCacheDataElseLoad || policy == .returnCacheDataDontLoad,
       let hit=session.configuration.urlCache?.cachedResponse(for:request){
      if let http=hit.response as? HTTPURLResponse,!(200...299).contains(http.statusCode){throw URLError(.badServerResponse)}
      return hit.data
    }
    let key=Key(request:request,session:ObjectIdentifier(session))
    let item=pending[key] ?? Pending(request,session:session)
    pending[key]=item
    item.join()
    return try await withTaskCancellationHandler {
      let result=await item.job.result
      item.complete()
      if !_Concurrency.Task.isCancelled {
        if item.leave() && pending[key]===item{pending[key]=nil}
        return try result.get()
      }
      throw CancellationError()
    } onCancel:{
      if item.leave() && pending[key]===item{pending[key]=nil}
    }
  }
}
