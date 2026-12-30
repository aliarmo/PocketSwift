// Local shape compositions only. The view carries a resource key rather
// than sending the original JSON in every patch to the browser.
struct LottieAnimation {
  let name:String
  static func named(_ name:String)->LottieAnimation?{
    guard !name.isEmpty,!name.contains("/"),!name.contains("\0") else{return nil}
    return LottieAnimation(name:name.hasSuffix(".json") ? name:name+".json")
  }
}
extension SwiftUI.Animation {
  static func named(_ name:String)->LottieAnimation?{LottieAnimation.named(name)}
}
enum LottieLoopMode:String {case playOnce,loop,autoReverse}
enum LottieBackgroundBehavior {case stop,pause,pauseAndRestore,forceFinish,continuePlaying}
class AnimationView:UIView{
  var animation:LottieAnimation?
  var backgroundBehavior=LottieBackgroundBehavior.pause
  var loopMode=LottieLoopMode.playOnce
  var animationSpeed:CGFloat=1
  var currentProgress:CGFloat=0
  private(set) var isAnimationPlaying=false
  override init(frame:CGRect = .zero){super.init(frame:frame);contentMode = .scaleAspectFit}
  convenience init(animation:LottieAnimation?){self.init();self.animation=animation}
  convenience init(name:String){self.init(animation:.named(name))}
  func play(){isAnimationPlaying=true}
  func pause(){isAnimationPlaying=false}
  func stop(){isAnimationPlaying=false;currentProgress=0}
  override func content()->PocketElement?{
    guard let file=animation?.name else{return nil}
    let mode:String
    switch contentMode{
    case .scaleAspectFit:mode="scaleAspectFit"
    case .scaleAspectFill:mode="scaleAspectFill"
    case .center:mode="center"
    case .scaleToFill,.redraw:mode="scaleToFill"
    }
    return PocketElement(.effect,"lottie \(isAnimationPlaying ? loopMode.rawValue:"paused") \(animationSpeed) \(currentProgress) \(mode) \(file)")
  }
}
typealias LottieAnimationView = AnimationView
