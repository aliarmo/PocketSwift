#sourceLocation(file:"PocketSwift+WebView.swift",line:1)
// A bounded, read-only article preview. Apply the same explicit approval,
// fixture and cancellation rules as URLSession. Web content is never run.
final class WKNavigation {}
enum WKNavigationActionPolicy {case allow,cancel,download}
enum WKNavigationType:Int{case other = -1,linkActivated,formSubmitted,backForward,reload,formResubmitted}
struct WKNavigationAction {
  let request:URLRequest
  var navigationType:WKNavigationType = .other
}
@MainActor @preconcurrency protocol WKNavigationDelegate:AnyObject {
  func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction)async->WKNavigationActionPolicy
  func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,
               decisionHandler:@escaping(WKNavigationActionPolicy)->Void)
  func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!)
  func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error)
  func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error)
}
extension WKNavigationDelegate {
  func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction,
               decisionHandler:@escaping(WKNavigationActionPolicy)->Void){decisionHandler(.allow)}
  func webView(_ webView:WKWebView,decidePolicyFor navigationAction:WKNavigationAction)async->WKNavigationActionPolicy{
    await withCheckedContinuation{reply in
      self.webView(webView,decidePolicyFor:navigationAction){reply.resume(returning:$0)}
    }
  }
  func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){}
  func webView(_ webView:WKWebView,didFail navigation:WKNavigation!,withError error:Error){}
  func webView(_ webView:WKWebView,didFailProvisionalNavigation navigation:WKNavigation!,withError error:Error){}
}
final class WKHTTPCookieStore {
  func setCookie(_ cookie:HTTPCookie)async{}
  func deleteCookie(_ cookie:HTTPCookie)async{}
  func allCookies()async->[HTTPCookie]{[]}
}
final class WKWebsiteDataStore {
  let httpCookieStore=WKHTTPCookieStore()
  private static let shared=WKWebsiteDataStore()
  static func `default`()->WKWebsiteDataStore{shared}
  static func nonPersistent()->WKWebsiteDataStore{WKWebsiteDataStore()}
}
enum WKUserScriptInjectionTime { case atDocumentStart,atDocumentEnd }
final class WKUserScript {
  init(source:String,injectionTime:WKUserScriptInjectionTime,forMainFrameOnly:Bool){}
}
struct WKScriptMessage{let name:String,body:Any}
protocol WKScriptMessageHandler:AnyObject{
  func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage)
}
final class WKUserContentController {
  private var handlers=[String:any WKScriptMessageHandler]()
  func add(_ handler:any WKScriptMessageHandler,name:String){handlers[name]=handler}
  func removeScriptMessageHandler(forName name:String){handlers[name]=nil}
  func addUserScript(_ userScript:WKUserScript){}
  func removeAllUserScripts(){}
}
protocol WKURLSchemeHandler:AnyObject{
  func webView(_ webView:WKWebView,start task:WKURLSchemeTask)
  func webView(_ webView:WKWebView,stop task:WKURLSchemeTask)
}
final class WKURLSchemeTask{
  let request:URLRequest
  private(set) var response:URLResponse?
  fileprivate var completed:((Result<String,Error>)->Void)?
  private var body=Data()
  fileprivate init(_ request:URLRequest){self.request=request}
  func didReceive(_ response:URLResponse){self.response=response}
  func didReceive(_ bytes:Data){
    guard completed != nil else{return}
    guard bytes.count<=2*1024*1024-body.count else{
      didFailWithError(URLError(.dataLengthExceedsMaximum));return
    }
    body.append(bytes)
  }
  func didFinish(){
    if let http=response as? HTTPURLResponse,!(200..<300).contains(http.statusCode){
      didFailWithError(URLError(.badServerResponse));return
    }
    guard let callback=completed else{return}
    completed=nil
    callback(.success(String(decoding:body,as:UTF8.self)))
  }
  func didFailWithError(_ error:Error){
    let callback=completed;completed=nil;callback?(.failure(error))
  }
}
final class WKWebViewConfiguration {
  fileprivate var handlers=[String:any WKURLSchemeHandler]()
  func setURLSchemeHandler(_ handler:(any WKURLSchemeHandler)?,forURLScheme scheme:String){
    let name=scheme.lowercased()
    guard !name.isEmpty,!["http","https","file","javascript","data","blob","about"].contains(name) else{return}
    handlers[name]=handler
  }
  var websiteDataStore=WKWebsiteDataStore.default()
  var userContentController=WKUserContentController()
}
final class WKWebView:UIView {
  private final class Watch {
    weak var observer:NSObject?
    let options:NSKeyValueObservingOptions
    let context:UnsafeMutableRawPointer?
    init(_ observer:NSObject,_ options:NSKeyValueObservingOptions,_ context:UnsafeMutableRawPointer?){
      self.observer=observer;self.options=options;self.context=context
    }
    func report(_ view:WKWebView,from old:Double?){
      var change=[NSKeyValueChangeKey:Any]()
      if options.contains(.new){change[.newKey]=view.estimatedProgress}
      if options.contains(.old){change[.oldKey]=old}
      observer?.observeValue(forKeyPath:"estimatedProgress",of:view,change:change,context:context)
    }
  }
  private var watches=[Watch]()
  private(set) var estimatedProgress=0.0 {
    didSet{
      guard oldValue != estimatedProgress else{return}
      watches.removeAll{$0.observer==nil}
      for watch in watches{watch.report(self,from:oldValue)}
    }
  }
  func addObserver(_ observer:NSObject,forKeyPath keyPath:String,options:NSKeyValueObservingOptions=[],context:UnsafeMutableRawPointer?){
    guard keyPath=="estimatedProgress" else{return}
    let watch=Watch(observer,options,context)
    watches.append(watch)
    if options.contains(.initial){watch.report(self,from:nil)}
  }
  func removeObserver(_ observer:NSObject,forKeyPath keyPath:String){
    if keyPath=="estimatedProgress"{watches.removeAll{$0.observer===observer}}
  }
  weak var navigationDelegate:(any WKNavigationDelegate)?
  let scrollView=UIScrollView()
  var allowsBackForwardNavigationGestures=false
  let configuration:WKWebViewConfiguration
  init(frame:CGRect = .zero,configuration:WKWebViewConfiguration=WKWebViewConfiguration()){
    self.configuration=configuration
    super.init(frame:frame)
  }
  func evaluateJavaScript(_ javaScriptString:String,completionHandler:((Any?,Error?)->Void)?=nil){
    // Only these constant, read-only queries have a local representation.
    // Never pass script strings to a browser execution context.
    switch javaScriptString.trimmingCharacters(in:.whitespacesAndNewlines){
    case "document.readyState":completionHandler?(estimatedProgress==1 ? "complete":"loading",nil);return
    case "document.documentElement.outerHTML":completionHandler?(renderedHTML,nil);return
    case "document.documentElement.scrollHeight","document.body.scrollHeight":
      completionHandler?(NSNumber(value:Double(max(frame.height,scrollView.contentSize.height))),nil);return
    default:break
    }
    completionHandler?(nil,URLError(.unsupportedURL))
  }
  func evaluateJavaScript(_ javaScriptString:String)async throws->Any?{
    try await withCheckedThrowingContinuation{reply in
      evaluateJavaScript(javaScriptString){value,error in
        if let error{reply.resume(throwing:error)}
        else{reply.resume(returning:value)}
      }
    }
  }
  private var request:URLRequest?
  private var localHTML:String?
  private(set) var renderedHTML=""
  private var schemeTask:WKURLSchemeTask?
  private var handler:(any WKURLSchemeHandler)?
  private var localError:String?
  private var navigation:WKNavigation?
  var url:URL? { request?.url }
  func stopLoading(){
    if let task=schemeTask,task.completed != nil{
      task.completed=nil
      handler?.webView(self,stop:task)
    }
    schemeTask=nil
    handler=nil
    navigation=nil
  }
  @discardableResult func reload()->WKNavigation?{
    stopLoading()
    if let request{return load(request)}
    if let localHTML{return loadHTMLString(localHTML,baseURL:nil)}
    return nil
  }
  private func start(_ request:URLRequest,handler:any WKURLSchemeHandler){
    self.handler=handler
    let task=WKURLSchemeTask(request)
    schemeTask=task
    task.completed={[weak self,navigation] result in
      guard let self,navigation===self.navigation else{return}
      self.estimatedProgress=1
      switch result{
      case .success(let source):
        self.renderedHTML=source
        self.localHTML=source
        self.navigationDelegate?.webView(self,didFinish:navigation)
      case .failure(let error):
        self.localError=error.localizedDescription
        self.navigationDelegate?.webView(self,didFailProvisionalNavigation:navigation,withError:error)
      }
      self.setNeedsLayout()
    }
    _Concurrency.Task{[weak self,navigation] in
      guard let self,navigation===self.navigation else{return}
      let action=WKNavigationAction(request:request)
      let policy=await self.navigationDelegate?.webView(self,decidePolicyFor:action) ?? .allow
      guard navigation===self.navigation else{return}
      if policy == .allow{handler.webView(self,start:task)}
      else{task.didFailWithError(URLError(.cancelled))}
    }
  }
  @discardableResult func load(_ request:URLRequest)->WKNavigation? {
    if self.request==request,let navigation{return navigation}
    stopLoading()
    localError=nil
    estimatedProgress=0.1
    self.request=request
    localHTML=nil
    navigation=WKNavigation()
    if let scheme=request.url?.scheme?.lowercased(),let handler=configuration.handlers[scheme]{
      start(request,handler:handler)
    }
    return navigation
  }
  @discardableResult func loadHTMLString(_ text:String,baseURL:URL?)->WKNavigation? {
    if request==nil,localHTML==text,let navigation{return navigation}
    stopLoading()
    localError=nil
    renderedHTML=text
    estimatedProgress=0.1
    request=nil
    localHTML=text
    navigation=WKNavigation()
    return navigation
  }
  override func content()->SwiftUI.PocketElement?{preview()}
  override func preview()->SwiftUI.PocketElement {
    let article=PocketArticle(request:handler==nil ? request:nil,localHTML:localError ?? localHTML,
      didRead:{[weak self] html in self?.renderedHTML=html},
      allow:{[weak self,navigation] request in
      guard let self,self.navigation===navigation else{return false}
      let action=WKNavigationAction(request:request)
      let policy=await self.navigationDelegate?.webView(self,decidePolicyFor:action) ?? .allow
      return policy == .allow && self.navigation===navigation
    }){[weak self,navigation] error in
      guard let self,self.navigation===navigation,self.handler==nil else{return}
      self.estimatedProgress=1
      if let error {self.navigationDelegate?.webView(self,didFailProvisionalNavigation:navigation,withError:error)}
      else {self.navigationDelegate?.webView(self,didFinish:navigation)}
    }
    return SwiftUI.PocketElement(.effect,"hosting",article)
  }
}
private struct PocketArticle:View {
  let request:URLRequest?
  let localHTML:String?
  let didRead:(String)->Void
  let allow:(URLRequest) async->Bool
  let completion:(Error?)->Void
  private struct Load:Equatable {let request:URLRequest?,html:String?,retry:Int}
  @State private var html:String?
  @State private var problem:String?
  @State private var retry=0
  var body:some View {
    VStack(spacing:10) {
      if let host=request?.url?.host{
        Text("Reader · "+host).font(.caption).foregroundStyle(.secondary)
      }
      if let article=localHTML ?? html {
        ScrollView {
          SwiftUI.PocketElement(.effect,"article "+String(article.prefix(262144)))
            .frame(maxWidth:.infinity,alignment:.leading).padding()
        }
      }else if let problem{
        Text(problem).foregroundStyle(.secondary)
        Button("Try again"){retry+=1}
      }else if request != nil{
        ProgressView()
      }
    }
    .frame(maxWidth:.infinity,maxHeight:.infinity)
    .task(id:Load(request:request,html:localHTML,retry:retry)){
      html=nil
      problem=nil
      guard let request else{if localHTML != nil{completion(nil)};return}
      guard await allow(request) else{
        if !_Concurrency.Task.isCancelled {problem="Navigation cancelled.";completion(URLError(.cancelled))}
        return
      }
      guard !_Concurrency.Task.isCancelled else{return}
      do{
        let (data,response)=try await URLSession.shared.data(for:request)
        if let response=response as? HTTPURLResponse,!(200..<300).contains(response.statusCode){
          throw URLError(.badServerResponse)
        }
        if !_Concurrency.Task.isCancelled{
          let source=String(decoding:data.prefix(524288),as:UTF8.self)
          html=source
          didRead(source)
          completion(nil)
        }
      }catch{
        if !_Concurrency.Task.isCancelled{problem="The article is unavailable offline.";completion(error)}
      }
    }
  }
}
