// UIScrollView is shared by collections, UIKit text views and web views.
protocol UIScrollViewDelegate:AnyObject {func scrollViewDidScroll(_ scrollView:UIScrollView)}
extension UIScrollViewDelegate {func scrollViewDidScroll(_ scrollView:UIScrollView){}}

final class NSKeyValueObservation {
  private var stop:(()->Void)?
  init(_ stop:@escaping ()->Void){self.stop=stop}
  func invalidate(){stop?();stop=nil}
  deinit{invalidate()}
}
struct NSKeyValueObservedChange<Value>{
  let oldValue,newValue:Value?
}
class UIScrollView:UIView {
  enum KeyboardDismissMode {case none,onDrag,interactive}
  var keyboardDismissMode=KeyboardDismissMode.none
  var alwaysBounceVertical=false,alwaysBounceHorizontal=false
  weak var delegate:(any UIScrollViewDelegate)?
  var contentInset=UIEdgeInsets.zero
  var adjustedContentInset:UIEdgeInsets{contentInset}
  var contentSize=CGSize.zero
  var frameLayoutGuide:UIView{self}
  var contentLayoutGuide:UIView{self}
  var isTracking=false,isDragging=false,isDecelerating=false
  var isScrollEnabled=true
  var showsHorizontalScrollIndicator=true,showsVerticalScrollIndicator=true
  var bounces=true
  var contentOffset=CGPoint.zero{
    didSet{
      guard oldValue != contentOffset else{return}
      let change=NSKeyValueObservedChange(oldValue:oldValue,newValue:contentOffset)
      for f in observers.values{f(self,change)}
      delegate?.scrollViewDidScroll(self)
    }
  }
  private var observers=[Int:(UIScrollView,NSKeyValueObservedChange<CGPoint>)->Void]()
  private var nextObserver=0
  func observe(_ key:KeyPath<UIScrollView,CGPoint>,
               changeHandler:@escaping (UIScrollView,NSKeyValueObservedChange<CGPoint>)->Void)->NSKeyValueObservation {
    nextObserver &+= 1
    let id=nextObserver
    observers[id]=changeHandler
    return NSKeyValueObservation{[weak self] in self?.observers[id]=nil}
  }
  private(set) var command="0"
  private var sequence=0
  func setContentOffset(_ point:CGPoint,animated:Bool){
    contentOffset=point
    request("position \(point.x) \(point.y)",animated)
  }
  func scrollRectToVisible(_ rect:CGRect,animated:Bool){
    let top=rect.minY-contentInset.top, bottom=rect.maxY+contentInset.bottom-bounds.height
    let y = min(top,max(bottom,contentOffset.y))
    guard y != contentOffset.y else{return}
    setContentOffset(CGPoint(x:contentOffset.x,y:max(0,y)),animated:animated)
  }
  func request(_ command:String,_ animated:Bool){
    sequence &+= 1
    self.command="\(sequence) \(animated ? 1:0) "+command
  }
  func scrolled(_ event:Event){
    if event.phase==6{frame.size=CGSize(width:event.x,height:event.y)}
    if event.phase==3{contentOffset=CGPoint(x:event.x,y:event.y)}
  }
}
