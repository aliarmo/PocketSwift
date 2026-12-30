// Swift-hosted pages participate in the normal scene and lifecycle. Retain
// the original coordinator, so the app decides page order and wrapping.
private final class HostingRootView<Content:View>:UIView{
  weak var host:UIHostingController<Content>?
  override func content()->PocketElement?{host?.preview()}
}
class UIHostingController<Content:View>: UIViewController {
  struct SizingOptions:OptionSet{
    let rawValue:Int
    static var intrinsicContentSize:Self{Self(rawValue:1)}
    static var preferredContentSize:Self{Self(rawValue:2)}
  }
  var sizingOptions=SizingOptions()
  var safeAreaRegions:SafeAreaRegions = .all
  func sizeThatFits(in size:CGSize)->CGSize{
    let proposed=view.sizeThatFits(size)
    return CGSize(width:min(size.width,proposed.width>0 ? proposed.width:size.width),
                  height:min(size.height,proposed.height>0 ? proposed.height:44))
  }
  var rootView:Content
  init(rootView:Content) {
    self.rootView=rootView
    super.init()
    let root=HostingRootView<Content>()
    root.host=self
    view=root
  }
  override func preview()->PocketElement { PocketElement(.effect,"hosting",rootView) }
}
protocol UIPageViewControllerDataSource:AnyObject {
  func pageViewController(_ controller:UIPageViewController,viewControllerBefore view:UIViewController) -> UIViewController?
  func pageViewController(_ controller:UIPageViewController,viewControllerAfter view:UIViewController) -> UIViewController?
}
protocol UIPageViewControllerDelegate:AnyObject {
  func pageViewController(_ controller:UIPageViewController,didFinishAnimating finished:Bool,previousViewControllers:[UIViewController],transitionCompleted completed:Bool)
}
extension UIPageViewControllerDelegate {
  func pageViewController(_ controller:UIPageViewController,didFinishAnimating finished:Bool,previousViewControllers:[UIViewController],transitionCompleted completed:Bool){}
}
class UIPageViewController:UIViewController {
  enum TransitionStyle { case scroll, pageCurl }
  enum NavigationOrientation { case horizontal, vertical }
  enum NavigationDirection { case forward, reverse }
  let navigationOrientation:NavigationOrientation
  weak var dataSource:(any UIPageViewControllerDataSource)?
  weak var delegate:(any UIPageViewControllerDelegate)?
  private(set) var viewControllers:[UIViewController]?
  override init(){navigationOrientation = .horizontal;super.init()}
  init(transitionStyle:TransitionStyle,navigationOrientation:NavigationOrientation,options:[String:Any]?=nil){
    self.navigationOrientation=navigationOrientation
    super.init()
  }
  func setViewControllers(_ controllers:[UIViewController]?,direction: NavigationDirection,animated:Bool,completion:((Bool)->Void)?=nil) {
    viewControllers=controllers
    completion?(true)
  }
  override func preview()->PocketElement {
    let views=viewControllers ?? []
    return PocketElement(.pager,navigationOrientation == .vertical ? "v":"h",views.first?.preview()) { [weak self] event in
      guard let self,let current=views.first,let dataSource=self.dataSource else{return}
      let next = event.x>0
        ? dataSource.pageViewController(self,viewControllerAfter:current)
        : dataSource.pageViewController(self,viewControllerBefore:current)
      guard let next,next !== current else {return}
      self.viewControllers=[next]
      self.delegate?.pageViewController(self,didFinishAnimating:true,previousViewControllers:views,transitionCompleted:true)
    }
  }
}

class UIPageControl:UIView {
  private static let proxy=UIPageControl()
  static func appearance()->UIPageControl{proxy}
  var currentPageIndicatorTintColor:UIColor?
  var pageIndicatorTintColor:UIColor?
  enum Event {case valueChanged}
  var numberOfPages=0
  var currentPage=0
  var hidesForSinglePage=false
  private var handler: ((UIPageControl)->Void)?
  func addTarget<T:AnyObject>(_ target:T,action:@escaping (T)->(UIPageControl)->Void,for event:Event){
    handler = { [weak target] control in if let target { action(target)(control) } }
  }
  func addAction(_ action:UIAction,for event:Event) {handler={_ in action.handler(action)}}
  func indicatorColors()->String{
    let active = (currentPageIndicatorTintColor ?? Self.proxy.currentPageIndicatorTintColor).map{Color($0).rawValue} ?? ""
    let idle = (pageIndicatorTintColor ?? Self.proxy.pageIndicatorTintColor).map{Color($0).rawValue} ?? ""
    return "\(active) \(idle)"
  }
  override func preview()->PocketElement{
    let count = hidesForSinglePage && numberOfPages<=1 ? 0:numberOfPages
    return PocketElement(.pageDots,"\(count) \(currentPage) "+indicatorColors()) { [weak self] e in
      guard let self,e.x>=0,e.x<Double(count) else{return}
      self.currentPage=Int(e.x)
      self.handler?(self)
    }
  }
}
