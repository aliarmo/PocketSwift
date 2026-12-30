#sourceLocation(file: "PocketSwift+Network.swift", line: 1)
// WASI Foundation does not ship FoundationNetworking. Only read-only GET
// requests enter the browser. No ambient cookies, credentials or server proxy.
struct URLRequest:Hashable {
  enum CachePolicy {
    case useProtocolCachePolicy, reloadIgnoringLocalCacheData, returnCacheDataElseLoad, returnCacheDataDontLoad
    case reloadIgnoringLocalAndRemoteCacheData, reloadRevalidatingCacheData
    static let reloadIgnoringCacheData = Self.reloadIgnoringLocalCacheData
  }
  var cachePolicy: CachePolicy
  var timeoutInterval: TimeInterval
  var url: URL?
  var httpMethod: String? = "GET"
  var httpShouldHandleCookies=true
  var httpBody: Data?
  // Headers participate in local cache identity only. Never forward an
  // app-supplied cookie, token or header to the browser's network layer.
  var allHTTPHeaderFields: [String:String]?
  init(url: URL,cachePolicy:CachePolicy = .useProtocolCachePolicy,timeoutInterval:TimeInterval=60) {
    self.url=url; self.cachePolicy=cachePolicy;self.timeoutInterval=timeoutInterval
  }
  func value(forHTTPHeaderField name:String)->String?{
    allHTTPHeaderFields?.first{$0.key.lowercased()==name.lowercased()}?.value
  }
  mutating func setValue(_ value:String?,forHTTPHeaderField name:String){
    var map=allHTTPHeaderFields ?? [:]
    if let old=map.keys.first(where:{$0.lowercased()==name.lowercased()}){map[old]=nil}
    map[name]=value
    allHTTPHeaderFields=map
  }
  mutating func addValue(_ value:String,forHTTPHeaderField name:String){
    setValue((self.value(forHTTPHeaderField:name).map{$0+","} ?? "")+value,forHTTPHeaderField:name)
  }
}
class URLResponse:CustomStringConvertible {
  let url: URL?
  let expectedContentLength: Int64
  var description:String{"Response for "+(url?.absoluteString ?? "")}
  init(url:URL,length:Int) {
    self.url=url
    expectedContentLength=Int64(length)
  }
}
final class HTTPURLResponse: URLResponse {
  let statusCode: Int
  private(set) var allHeaderFields:[AnyHashable:Any]=[:]
  override var description:String{String(statusCode)+" "+super.description}
  convenience init?(url:URL,statusCode:Int,httpVersion:String?,headerFields:[String:String]?){
    guard (100...599).contains(statusCode) else{return nil}
    self.init(url:url,statusCode:statusCode,length:Int(headerFields?["Content-Length"] ?? "") ?? -1)
    if let headerFields{allHeaderFields=headerFields}
  }
  func value(forHTTPHeaderField name:String)->String?{
    allHeaderFields.first{($0.key as? String)?.lowercased()==name.lowercased()}?.value as? String
  }
  init(url: URL, statusCode: Int,length:Int) {
    self.statusCode = statusCode
    super.init(url:url,length:length)
  }
}
struct CachedURLResponse {
  let response:URLResponse
  let data:Data
}
final class URLCache {
  static var shared=URLCache(memoryCapacity:8*1024*1024,diskCapacity:0)
  let memoryCapacity:Int
  let diskCapacity=0
  private(set) var currentMemoryUsage=0
  private struct Key:Hashable {
    let url:URL
    let headers:[String:String]
    init?(_ request:URLRequest){
      guard let url=request.url,(request.httpMethod ?? "GET").uppercased()=="GET",request.httpBody==nil else{return nil}
      self.url=url
      var fields=[String:String]()
      for (key,value) in request.allHTTPHeaderFields ?? [:] {
        let field=key.lowercased()
        if field != "if-none-match" && field != "if-modified-since"{fields[field]=value}
      }
      headers=fields
    }
  }
  private var entries=[Key:CachedURLResponse]()
  private var order=[Key]()
  init(memoryCapacity:Int,diskCapacity:Int,diskPath:String?=nil){
    self.memoryCapacity=max(0,min(memoryCapacity,16*1024*1024))
  }
  func cachedResponse(for request:URLRequest)->CachedURLResponse? {
    guard let key=Key(request),let entry=entries[key] else{return nil}
    if order.last != key {order.removeAll{$0==key};order.append(key)}
    return entry
  }
  func storeCachedResponse(_ response:CachedURLResponse,for request:URLRequest){
    guard let key=Key(request),memoryCapacity>0 else{return}
    removeCachedResponse(for:request)
    let bytes=response.data.count
    guard bytes<=memoryCapacity else{return}
    while currentMemoryUsage+bytes>memoryCapacity || order.count>=128 {
      let oldest=order.removeFirst()
      currentMemoryUsage-=entries.removeValue(forKey:oldest)?.data.count ?? 0
    }
    order.append(key)
    entries[key]=response
    currentMemoryUsage+=bytes
  }
  func removeCachedResponse(for request:URLRequest){
    guard let key=Key(request),let entry=entries.removeValue(forKey:key) else{return}
    order.removeAll{$0==key}
    currentMemoryUsage-=entry.data.count
  }
  func removeAllCachedResponses(){entries.removeAll();order.removeAll();currentMemoryUsage=0}
}
protocol URLSessionDelegate:AnyObject {
  func urlSession(_ session:URLSession,didBecomeInvalidWithError error:Error?)
}
extension URLSessionDelegate {
  func urlSession(_ session:URLSession,didBecomeInvalidWithError error:Error?){}
}
protocol URLSessionTaskDelegate:URLSessionDelegate {
  func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?)
}
extension URLSessionTaskDelegate{
  func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){}
}
protocol URLSessionDataDelegate:URLSessionTaskDelegate {
  func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive response:URLResponse,
                  completionHandler:@escaping(URLSession.ResponseDisposition)->Void)
  func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive data:Data)
}
extension URLSessionDataDelegate {
  func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive response:URLResponse,
                  completionHandler:@escaping(URLSession.ResponseDisposition)->Void){completionHandler(.allow)}
  func urlSession(_ session:URLSession,dataTask:URLSessionDataTask,didReceive data:Data){}
}
// Cookie APIs describe values created by Swift itself. Operations on the
// website store always see an empty jar. Neither cookies nor Set-Cookie
// travel through the browser request bridge.
struct HTTPCookiePropertyKey:RawRepresentable,Hashable {
  let rawValue:String
  static let domain=Self(rawValue:"Domain"), path=Self(rawValue:"Path")
  static let name=Self(rawValue:"Name"), value=Self(rawValue:"Value")
  static let expires=Self(rawValue:"Expires"), secure=Self(rawValue:"Secure")
}
final class HTTPCookie {
  let domain,path,name,value:String
  let expiresDate:Date?
  let isSecure:Bool
  init?(properties:[HTTPCookiePropertyKey:Any]){
    guard let domain=properties[.domain] as? String,let path=properties[.path] as? String,
      let name=properties[.name] as? String,let value=properties[.value] as? String else{return nil}
    self.domain=domain; self.path=path; self.name=name; self.value=value
    expiresDate=properties[.expires] as? Date
    isSecure=properties[.secure] != nil
  }
}
enum HTTPCookieAcceptPolicy { case always,never,onlyFromMainDocumentDomain }
final class HTTPCookieStorage {
  static let shared=HTTPCookieStorage()
  var cookieAcceptPolicy:HTTPCookieAcceptPolicy = .never
  var cookies:[HTTPCookie]? {[]}
  func cookies(for url:URL)->[HTTPCookie]? {[]}
  func setCookie(_ cookie:HTTPCookie){}
  func deleteCookie(_ cookie:HTTPCookie){}
}
final class URLSessionConfiguration {
  var protocolClasses:[AnyClass]?
  var httpMaximumConnectionsPerHost=6
  var waitsForConnectivity=false
  var httpCookieStorage:HTTPCookieStorage? = .shared
  var httpShouldSetCookies=false
  var httpCookieAcceptPolicy:HTTPCookieAcceptPolicy = .never
  var requestCachePolicy:URLRequest.CachePolicy = .useProtocolCachePolicy
  var urlCache:URLCache? = .shared
  var timeoutIntervalForRequest:TimeInterval=60
  var timeoutIntervalForResource:TimeInterval=604800
  static var `default`:URLSessionConfiguration{URLSessionConfiguration()}
  static var ephemeral:URLSessionConfiguration{
    let value=URLSessionConfiguration()
    value.urlCache=URLCache(memoryCapacity:4*1024*1024,diskCapacity:0)
    return value
  }
}
enum URLCacheStoragePolicy {case allowed,allowedInMemoryOnly,notAllowed}
protocol URLProtocolClient:AnyObject {
  func urlProtocol(_ loader:URLProtocol,didReceive response:URLResponse,cacheStoragePolicy:URLCacheStoragePolicy)
  func urlProtocol(_ loader:URLProtocol,didLoad bytes:Data)
  func urlProtocolDidFinishLoading(_ loader:URLProtocol)
  func urlProtocol(_ loader:URLProtocol,didFailWithError error:Error)
}
class URLProtocol:SwiftUI.NSObject {
  let request:URLRequest
  let cachedResponse:CachedURLResponse?
  weak var client:(any URLProtocolClient)?
  required init(request:URLRequest,cachedResponse:CachedURLResponse?,client:(any URLProtocolClient)?){
    self.request=request
    self.cachedResponse=cachedResponse
    self.client=client
  }
  class func canInit(with request:URLRequest)->Bool{false}
  class func canonicalRequest(for request:URLRequest)->URLRequest{request}
  class func requestIsCacheEquivalent(_ a:URLRequest,to b:URLRequest)->Bool{a==b}
  func startLoading(){client?.urlProtocol(self,didFailWithError:URLError(.unsupportedURL))}
  func stopLoading(){}
}
// App-defined handlers produce data inside the Swift worker. There is no
// host transport or fallback if the selected handler fails. A session
// without a matching handler still passes through the GET approval flow.
private final class LocalProtocolLoad:URLProtocolClient,@unchecked Sendable {
  typealias Reply=(Data,URLResponse)
  private var loader:URLProtocol?
  private var reply:CheckedContinuation<Reply,Error>?
  private var response:URLResponse?
  private var bytes=Data()
  private var cache=false
  private func finish(_ result:Result<Reply,Error>,stop:Bool=false){
    guard let reply else{return}
    self.reply=nil
    let instance=loader
    loader=nil
    instance?.client=nil
    if stop{instance?.stopLoading()}
    reply.resume(with:result)
  }
  func urlProtocol(_ loader:URLProtocol,didReceive response:URLResponse,cacheStoragePolicy:URLCacheStoragePolicy){
    guard loader===self.loader else{return}
    self.response=response
    cache=cacheStoragePolicy != .notAllowed
    bytes.removeAll(keepingCapacity:true)
  }
  func urlProtocol(_ loader:URLProtocol,didLoad chunk:Data){
    guard loader===self.loader else{return}
    guard chunk.count<=2*1024*1024-bytes.count else{
      finish(.failure(URLError(.dataLengthExceedsMaximum)),stop:true)
      return
    }
    bytes.append(chunk)
  }
  func urlProtocolDidFinishLoading(_ loader:URLProtocol){
    guard loader===self.loader else{return}
    guard let response else{finish(.failure(URLError(.badServerResponse)));return}
    finish(.success((bytes,response)))
  }
  func urlProtocol(_ loader:URLProtocol,didFailWithError error:Error){
    if loader===self.loader{finish(.failure(error))}
  }
  func load(_ type:URLProtocol.Type,_ request:URLRequest,_ configuration:URLSessionConfiguration) async throws->Reply{
    let canonical=type.canonicalRequest(for:request)
    let cached=configuration.urlCache?.cachedResponse(for:canonical)
    let result:Reply=try await withTaskCancellationHandler {
      try _Concurrency.Task.checkCancellation()
      return try await withCheckedThrowingContinuation { token in
        self.reply=token
        let loader=type.init(request:canonical,cachedResponse:cached,client:self)
        self.loader=loader
        loader.startLoading()
        if self.reply != nil{
          let delay=min(3600,max(0.05,configuration.timeoutIntervalForRequest))
          SwiftUI.DispatchQueue.main.asyncAfter(deadline:.now()+delay){[weak self] in
            self?.finish(.failure(URLError(.timedOut)),stop:true)
          }
        }
      }
    } onCancel:{
      SwiftUI.DispatchQueue.main.async{self.finish(.failure(CancellationError()),stop:true)}
    }
    if cache {configuration.urlCache?.storeCachedResponse(CachedURLResponse(response:result.1,data:result.0),for:canonical)}
    return result
  }
}
private final class PreviewDownload {
  static var requests = [UInt64:PreviewDownload]()
  static var next: UInt64 = 0
  let id: UInt64
  let url: URL
  let session:URLSession
  let completion: CheckedContinuation<(Data,URLResponse), any Swift.Error>
  init(id:UInt64,url:URL,session:URLSession,completion:CheckedContinuation<(Data,URLResponse), any Swift.Error>){
    self.id=id; self.url=url; self.completion=completion; self.session=session
  }
  static func render(){
    // Keep the visible bridge small. A TaskGroup often submits an entire
    // feed at once. Queue the rest in Swift instead of dropping story nine.
    var active=[ObjectIdentifier:[String:Int]]()
    var visible=0
    for id in requests.keys.sorted() {
      if visible>=8{break}
      guard let item=requests[id] else {continue}
      let key=ObjectIdentifier(item.session),host=item.url.host?.lowercased() ?? ""
      let count=active[key]?[host] ?? 0
      if count>=max(1,item.session.configuration.httpMaximumConnectionsPerHost){continue}
      active[key,default:[:]][host]=count+1
      visible+=1
      SwiftUI.PocketElement(.request, "\(id)\0"+item.url.absoluteString) { event in
        guard let job=requests.removeValue(forKey:id) else {return}
        guard (100...599).contains(event.x) && event.phase==17 else {
          job.completion.resume(throwing:URLError(.notConnectedToInternet))
          return
        }
        let data = Data(SwiftUI.input)
        let response = HTTPURLResponse(url:job.url,statusCode:Int(event.x),length:data.count)
        job.completion.resume(returning:(data,response))
      }.emit(0,0xf300_0000_0000_0000 &+ id)
    }
  }
}
final class URLSession {
  enum ResponseDisposition:Int{case cancel,allow}
  static let shared = URLSession()
  let configuration:URLSessionConfiguration
  private(set) var delegate:(any URLSessionDelegate)?
  private var tasks=[ObjectIdentifier:URLSessionTask]()
  private var closing=false
  init(configuration:URLSessionConfiguration = .default,delegate:(any URLSessionDelegate)?=nil,delegateQueue:AnyObject?=nil){
    self.configuration=configuration
    self.delegate=delegate
  }
  fileprivate func started(_ task:URLSessionTask)->Bool{
    if self===URLSession.shared{return true}
    let id=ObjectIdentifier(task)
    guard !closing || tasks[id] != nil else{return false}
    tasks[id]=task
    return true
  }
  fileprivate func finished(_ task:URLSessionTask){
    if self===URLSession.shared{return}
    tasks.removeValue(forKey:ObjectIdentifier(task))
    if closing{releaseDelegate()}
  }
  private func releaseDelegate(){
    if tasks.isEmpty,let last=delegate{
      delegate=nil
      last.urlSession(self,didBecomeInvalidWithError:nil)
    }
  }
  func finishTasksAndInvalidate(){
    guard self !== URLSession.shared else{return}
    closing=true
    releaseDelegate()
  }
  func invalidateAndCancel(){
    finishTasksAndInvalidate()
    for task in tasks.values{task.cancel()}
  }
  func data(from url: URL) async throws -> (Data,URLResponse) {
    try await data(for:URLRequest(url:url))
  }
  func download(from url:URL,delegate:(any URLSessionTaskDelegate)?=nil) async throws -> (URL,URLResponse){
    try await download(for:URLRequest(url:url),delegate:delegate)
  }
  func download(for request:URLRequest,delegate:(any URLSessionTaskDelegate)?=nil) async throws -> (URL,URLResponse){
    let (bytes,response)=try await data(for:request,delegate:delegate)
    try _Concurrency.Task.checkCancellation()
    // This is the worker's transient, in-memory WASI directory.
    let file=URL(fileURLWithPath:"/tmp/"+UUID().uuidString)
    try bytes.write(to:file)
    return (file,response)
  }
  func data(for request:URLRequest,delegate:(any URLSessionTaskDelegate)?=nil) async throws -> (Data,URLResponse) {
    if let handlers=configuration.protocolClasses {
      for case let type as URLProtocol.Type in handlers where type.canInit(with:request) {
        return try await LocalProtocolLoad().load(type,request,configuration)
      }
    }
    guard let url=request.url, let scheme=url.scheme?.lowercased(), ["http","https"].contains(scheme),
          url.absoluteString.utf8.count <= 4096, url.host != nil, url.user == nil, url.password == nil,
          (request.httpMethod ?? "GET").uppercased()=="GET", request.httpBody==nil
    else { throw URLError(.unsupportedURL) }
    try _Concurrency.Task.checkCancellation()
    let policy=request.cachePolicy == .useProtocolCachePolicy ? configuration.requestCachePolicy : request.cachePolicy
    if policy == .returnCacheDataElseLoad || policy == .returnCacheDataDontLoad {
      if let hit=configuration.urlCache?.cachedResponse(for:request){return (hit.data,hit.response)}
      if policy == .returnCacheDataDontLoad{throw URLError(.resourceUnavailable)}
    }
    guard PreviewDownload.requests.count<256 else { throw URLError(.resourceUnavailable) }
    PreviewDownload.next &+= 1
    let id=PreviewDownload.next
    let result:(Data,URLResponse)=try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { token in
        SwiftUI.emitRequests=PreviewDownload.render
        PreviewDownload.requests[id]=PreviewDownload(id:id,url:url,session:self,completion:token)
      }
    } onCancel: {
      SwiftUI.DispatchQueue.main.async {
        PreviewDownload.requests.removeValue(forKey:id)?.completion.resume(throwing:CancellationError())
      }
    }
    if let status=(result.1 as? HTTPURLResponse)?.statusCode,(200...299).contains(status){
      configuration.urlCache?.storeCachedResponse(CachedURLResponse(response:result.1,data:result.0),for:request)
    }
    return result
  }
}

// Completion-handler clients must enter the same request queue as async
// clients. In particular constructing a data task never starts a request.
class URLSessionTask {
  enum State: Int { case running, suspended, canceling, completed }
  typealias Completion = (Data?, URLResponse?, Error?) -> Void
  let originalRequest: URLRequest?
  var currentRequest: URLRequest? { originalRequest }
  private(set) var state: State = .suspended
  private(set) var response: URLResponse?
  private(set) var error: Error?
  private let session: URLSession
  private var completion: Completion?
  private var job: _Concurrency.Task<Void,Never>?
  private var suspensions = 1
  private var pending: Result<(Data,URLResponse),Error>?

  private var awaitingResponse=false
  private var accepted=false
  fileprivate init(_ request: URLRequest, session: URLSession, completion: Completion?=nil) {
    originalRequest = request
    self.session = session
    self.completion = completion
  }

  func resume() {
    guard state == .suspended, let request = originalRequest else { return }
    suspensions -= 1
    guard suspensions == 0 else { return }
    state = .running
    guard session.started(self) else{cancel();return}
    if awaitingResponse{return}
    if let result = pending {
      pending = nil
      SwiftUI.DispatchQueue.main.async { self.finish(result) }
    } else if job == nil {
      job = _Concurrency.Task {
        do { self.finish(.success(try await session.data(for: request))) }
        catch { self.finish(.failure(error)) }
      }
    }
  }

  func suspend() {
    guard state == .running || state == .suspended else { return }
    suspensions += 1
    state = .suspended
  }

  func cancel() {
    guard state != .completed && state != .canceling else { return }
    state = .canceling
    job?.cancel()
    // A suspended task may not have a running continuation.
    SwiftUI.DispatchQueue.main.async { self.finish(.failure(URLError(.cancelled))) }
  }

  private func finish(_ result: Result<(Data,URLResponse),Error>) {
    guard state != .completed else{return}
    if state == .suspended {
      pending = result
      job = nil
      return
    }
    job = nil
    pending = nil
    // Use the same approved, size-bounded transport as completion handlers.
    // Wait for an explicit response decision before exposing any body bytes.
    if state != .canceling,completion==nil,case let .success((data,response))=result,
       let task=self as? URLSessionDataTask,let observer=session.delegate as? any URLSessionDataDelegate{
      self.response=response
      if !accepted{
        if awaitingResponse{return}
        awaitingResponse=true
        observer.urlSession(session,dataTask:task,didReceive:response){[weak self] decision in
          guard let self,self.awaitingResponse,self.state != .completed else{return}
          self.awaitingResponse=false
          if decision == .allow{
            self.accepted=true
            self.finish(result)
          }else{self.cancel()}
        }
        return
      }
      if !data.isEmpty{observer.urlSession(session,dataTask:task,didReceive:data)}
    }
    let cancelled = state == .canceling
    let handler=completion
    completion = nil
    awaitingResponse=false
    state = .completed
    defer{session.finished(self)}
    func callback(_ data:Data?,_ response:URLResponse?,_ error:Error?){
      if let handler{handler(data,response,error)}
      else{(session.delegate as? any URLSessionTaskDelegate)?.urlSession(session,task:self,didCompleteWithError:error)}
    }
    if cancelled {
      error = URLError(.cancelled)
      callback(nil,nil,error)
      return
    }
    switch result {
    case let .success((data, response)):
      self.response = response
      callback(data,response,nil)
    case let .failure(failure):
      error = failure
      callback(nil,nil,failure)
    }
  }
}

final class URLSessionDataTask: URLSessionTask {}
extension URLSession {
  func dataTask(with url:URL)->URLSessionDataTask{dataTask(with:URLRequest(url:url))}
  func dataTask(with request:URLRequest)->URLSessionDataTask{URLSessionDataTask(request,session:self)}
  func dataTask(with url: URL, completionHandler: @escaping URLSessionTask.Completion) -> URLSessionDataTask {
    dataTask(with: URLRequest(url:url), completionHandler:completionHandler)
  }
  func dataTask(with request: URLRequest, completionHandler: @escaping URLSessionTask.Completion) -> URLSessionDataTask {
    URLSessionDataTask(request, session:self, completion:completionHandler)
  }
}

// A cold subscription uses the same consent, local fixture, cache and
// cancellation path as async URLSession. The worker has one main queue.
extension URLSession {
  struct DataTaskPublisher:SwiftUI.PocketSource {
    typealias Output=(data:Data,response:URLResponse)
    typealias Failure=URLError
    let request:URLRequest
    let session:URLSession
    func eraseToAnyPublisher()->SwiftUI.AnyPublisher<Output,Failure>{
      SwiftUI.AnyPublisher(source:request.url?.absoluteString ?? ""){finish,deliver in
        let job=_Concurrency.Task {
          do {
            let result=try await session.data(for:request)
            if _Concurrency.Task.isCancelled{return}
            deliver(result)
            if !_Concurrency.Task.isCancelled{finish(.finished)}
          }catch{
            if !_Concurrency.Task.isCancelled{finish(.failure(error as? URLError ?? URLError(.unknown)))}
          }
        }
        return SwiftUI.AnyCancellable{job.cancel()}
      }
    }
  }
  func dataTaskPublisher(for url:URL)->DataTaskPublisher{dataTaskPublisher(for:URLRequest(url:url))}
  func dataTaskPublisher(for request:URLRequest)->DataTaskPublisher{DataTaskPublisher(request:request,session:self)}
}
protocol TopLevelDecoder {
  associatedtype Input
  func decode<T:Decodable>(_ type:T.Type,from input:Input)throws->T
}
protocol TopLevelEncoder{
  associatedtype Output
  func encode<T:Encodable>(_ value:T)throws->Output
}
extension JSONEncoder:TopLevelEncoder{typealias Output=Data}
extension PropertyListEncoder:TopLevelEncoder{typealias Output=Data}
extension JSONDecoder:TopLevelDecoder{typealias Input=Data}
extension PropertyListDecoder:TopLevelDecoder{typealias Input=Data}
extension SwiftUI.Publisher {
  func encode<E:TopLevelEncoder>(encoder:E)->SwiftUI.AnyPublisher<E.Output,Error> where Output:Encodable{
    tryMap{try encoder.encode($0)}
  }
  func decode<T:Decodable,D:TopLevelDecoder>(type:T.Type,decoder:D)->SwiftUI.AnyPublisher<T,Error> where D.Input==Output{
    tryMap{try decoder.decode(type,from:$0)}
  }
}
