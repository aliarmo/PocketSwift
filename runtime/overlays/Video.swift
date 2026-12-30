#sourceLocation(file:"PocketSwift+Video.swift",line:1)
typealias CMTimeScale=Int32
typealias CMTimeValue=Int64
struct CMTime:Equatable,Comparable,Sendable {
  var value:CMTimeValue
  var timescale:CMTimeScale
  static let zero=Self(value:0,timescale:1)
  static let invalid=Self(value:0,timescale:0)
  static let indefinite=Self(value:1,timescale:0)
  init(value:CMTimeValue,timescale:CMTimeScale){self.value=value;self.timescale=timescale}
  init(seconds:Double,preferredTimescale:CMTimeScale){
    guard seconds.isFinite,preferredTimescale>0,
      let ticks=Int64(exactly:(seconds*Double(preferredTimescale)).rounded()) else{self = .invalid;return}
    self.init(value:ticks,timescale:preferredTimescale)
  }
  var isValid:Bool{timescale>0 || value != 0}
  var isNumeric:Bool{timescale>0}
  var seconds:Double{timescale>0 ? Double(value)/Double(timescale):Double.nan}
  static func ==(a:Self,b:Self)->Bool{
    a.isNumeric && b.isNumeric ? a.seconds==b.seconds:a.value==b.value && a.timescale==b.timescale
  }
  static func <(a:Self,b:Self)->Bool{a.seconds<b.seconds}
}
func CMTimeGetSeconds(_ time:CMTime)->Double{time.seconds}
func CMTimeMake(value:CMTimeValue,timescale:CMTimeScale)->CMTime{CMTime(value:value,timescale:timescale)}
func CMTimeMakeWithSeconds(_ seconds:Double,preferredTimescale:CMTimeScale)->CMTime{
  CMTime(seconds:seconds,preferredTimescale:preferredTimescale)
}

final class AVPlayerItem {
  enum Status {case unknown,readyToPlay,failed}
  let url:URL
  fileprivate(set) var duration:CMTime = .indefinite
  fileprivate(set) var status:Status = .unknown
  init(url:URL){self.url=url}
}
final class AVPlayer {
  enum TimeControlStatus {case paused,waitingToPlayAtSpecifiedRate,playing}
  enum ActionAtItemEnd {case pause,advance,none}
  typealias Status=AVPlayerItem.Status
  private(set) var currentItem:AVPlayerItem?
  var actionAtItemEnd:ActionAtItemEnd = .pause
  var isMuted=false
  var volume:Float=1
  private var speed:Float=0
  private var position:CMTime = .zero
  private var revision:UInt32=0
  private var seekRevision:UInt32=0
  private var seekTarget:Double=0
  private static var nextID:UInt32=0
  private var identifier:UInt32=0
  init(playerItem:AVPlayerItem?=nil){replaceCurrentItem(with:playerItem)}
  convenience init(url:URL){self.init(playerItem:AVPlayerItem(url:url))}
  var rate:Float{
    get{speed}
    set{speed=newValue.isFinite ? max(0,min(16,newValue)):0;revision &+= 1}
  }
  var status:Status{currentItem?.status ?? .unknown}
  var timeControlStatus:TimeControlStatus{
    if speed==0{return .paused}
    return status == .readyToPlay ? .playing:.waitingToPlayAtSpecifiedRate
  }
  func replaceCurrentItem(with item:AVPlayerItem?){
    Self.nextID &+= 1
    identifier=Self.nextID
    currentItem=item
    position = .zero
    seekRevision=0
    seekTarget=0
    if item==nil{speed=0}
    revision &+= 1
  }
  func play(){rate=1}
  func playImmediately(atRate rate:Float){self.rate=rate}
  func pause(){rate=0}
  func currentTime()->CMTime{position}
  func seek(to time:CMTime,toleranceBefore:CMTime = .zero,toleranceAfter:CMTime = .zero){
    guard time.isNumeric else{return}
    seekTarget=max(0,time.seconds)
    position=CMTime(seconds:seekTarget,preferredTimescale:600)
    seekRevision &+= 1
    revision &+= 1
  }
  fileprivate var instructions:String{
    let gain=volume.isFinite ? max(0,min(volume,1)):0
    let fields="\(identifier) \(revision) \(speed) \(gain) \(isMuted ? 1:0) \(seekRevision) \(seekTarget)"
    return fields+"\0"+(currentItem?.url.absoluteString ?? "")
  }
  fileprivate func report(_ event:SwiftUI.Event){
    guard UInt32(exactly:event.startY)==identifier,let item=currentItem else{return}
    if event.startX < 0{item.status = .failed;speed=0;return}
    item.status = .readyToPlay
    if event.y.isFinite,event.y>=0 {item.duration=CMTime(seconds:event.y,preferredTimescale:600)}
    position=CMTime(seconds:max(0,event.x),preferredTimescale:600)
    speed=Float(event.startX)
  }
}
struct VideoPlayer:SwiftUI.View {
  let player:AVPlayer?
  init(player:AVPlayer?){self.player=player}
  var body:some SwiftUI.View{
    SwiftUI.PocketElement(.effect,"video "+(player?.instructions ?? "0 0 0 1 0 0 0\0")){event in
      player?.report(event)
    }.frame(maxWidth:.infinity,maxHeight:.infinity)
  }
}
