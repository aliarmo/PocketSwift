#sourceLocation(file:"PocketSwift+Audio.swift",line:1)
import struct Foundation.Notification
// Playback is local to the document. Never change system routing or duck
// other applications. Recording still requires a native device.
enum PreviewAudioError: Swift.Error { case unavailable }
let AVAudioSessionInterruptionTypeKey="AVAudioSessionInterruptionTypeKey"
extension Notification.Name {
  static var AVAudioEngineConfigurationChange:Self{Self("AVAudioEngineConfigurationChange")}
}
struct AVFileType: RawRepresentable {
  let rawValue: String
  static let m4a = Self(rawValue: "com.apple.m4a-audio")
  static let wav = Self(rawValue: "com.microsoft.waveform-audio")
  static let mp3 = Self(rawValue: "public.mp3")
}
final class AVAudioSession {
  enum InterruptionType:UInt {case ended,began}
  static var interruptionNotification:Notification.Name{Notification.Name("AVAudioSessionInterruptionNotification")}
  static var routeChangeNotification:Notification.Name{Notification.Name("AVAudioSessionRouteChangeNotification")}
  static var mediaServicesWereResetNotification:Notification.Name{Notification.Name("AVAudioSessionMediaServicesWereResetNotification")}
  var sampleRate:Double{44100}
  var outputLatency:TimeInterval{0}
  enum Category { case playback, ambient, soloAmbient, playAndRecord,record }
  enum Mode { case `default`, moviePlayback, spokenAudio,measurement }
  enum RecordPermission {case undetermined,denied,granted}
  var recordPermission:RecordPermission{.denied}
  func requestRecordPermission(_ reply:@escaping(Bool)->Void){DispatchQueue.main.async{reply(false)}}
  private static let instance = AVAudioSession()
  static func sharedInstance() -> AVAudioSession { instance }
  struct CategoryOptions:OptionSet{
    let rawValue:UInt
    static let mixWithOthers=Self(rawValue:1),duckOthers=Self(rawValue:2)
  }
  private(set) var category:Category = .soloAmbient
  private(set) var mode:Mode = .default
  func setCategory(_ category: Category, mode: Mode = .default, options:CategoryOptions=[]) throws {
    guard category != .record, category != .playAndRecord else{throw PreviewAudioError.unavailable}
    self.category=category
    self.mode=mode
  }
  struct SetActiveOptions:OptionSet{
    let rawValue:UInt
    static let notifyOthersOnDeactivation=Self(rawValue:1)
  }
  private(set) var isActive=false
  func setActive(_ active:Bool,options:SetActiveOptions=[])throws{isActive=active}
}
final class AVAudioPlayer {
  init() {}
  var currentTime: TimeInterval = 0
  var volume: Float = 1
  var numberOfLoops: Int = 0
  let isPlaying = false
  init(contentsOf url: URL, fileTypeHint: String? = nil) throws { throw PreviewAudioError.unavailable }
  init(data: Data,fileTypeHint:String? = nil) throws { throw PreviewAudioError.unavailable }
  @discardableResult func prepareToPlay() -> Bool { false }
  @discardableResult func play() -> Bool { false }
  func pause() {}
  func stop() {}
}

let AVSpeechUtteranceDefaultSpeechRate:Float=0.5
let AVSpeechUtteranceMinimumSpeechRate:Float=0
let AVSpeechUtteranceMaximumSpeechRate:Float=1
enum AVSpeechBoundary { case immediate, word }
enum AVSpeechSynthesisVoiceQuality:Int { case `default`=1, enhanced=2, premium=3 }
final class AVSpeechSynthesisVoice {
  let language:String
  var name:String{language}
  var identifier:String{"local."+language}
  convenience init?(identifier:String){
    guard identifier.hasPrefix("local.") else{return nil}
    self.init(language:String(identifier.dropFirst(6)))
  }
  var quality:AVSpeechSynthesisVoiceQuality{.default}
  init?(language:String?){
    let tag=language ?? ""
    guard tag.utf8.count<=63,tag.utf8.allSatisfy({(65...90).contains($0) || (97...122).contains($0) || $0==45 || $0==95 || (48...57).contains($0)}) else{return nil}
    self.language=tag
  }
  // Keep the system's installed voices private. Resolve a language on the
  // host only when the user sees the text and chooses a local voice.
  static func speechVoices()->[AVSpeechSynthesisVoice]{[]}
}
final class AVSpeechUtterance {
  let speechString:String
  var voice:AVSpeechSynthesisVoice?
  var rate=AVSpeechUtteranceDefaultSpeechRate
  var pitchMultiplier:Float=1
  var volume:Float=1
  var postUtteranceDelay:Double=0
  init(string:String){speechString=string}
}
protocol AVSpeechSynthesizerDelegate:AnyObject {
  func speechSynthesizer(_ synthesizer:AVSpeechSynthesizer,didStart utterance:AVSpeechUtterance)
  func speechSynthesizer(_ synthesizer:AVSpeechSynthesizer,didFinish utterance:AVSpeechUtterance)
  func speechSynthesizer(_ synthesizer:AVSpeechSynthesizer,didCancel utterance:AVSpeechUtterance)
}
extension AVSpeechSynthesizerDelegate {
  func speechSynthesizer(_ synthesizer:AVSpeechSynthesizer,didStart utterance:AVSpeechUtterance){}
  func speechSynthesizer(_ synthesizer:AVSpeechSynthesizer,didFinish utterance:AVSpeechUtterance){}
  func speechSynthesizer(_ synthesizer:AVSpeechSynthesizer,didCancel utterance:AVSpeechUtterance){}
}
final class AVSpeechSynthesizer {
  private struct Request {
    let owner:AVSpeechSynthesizer
    let utterance:AVSpeechUtterance
    let id:UInt64
  }
  private static var sequence:UInt64=0
  private static var pending=[Request]()
  weak var delegate:AVSpeechSynthesizerDelegate?
  var isSpeaking:Bool{Self.pending.contains{$0.owner === self}}
  var usesApplicationAudioSession=true
  private(set) var isPaused=false
  @discardableResult func pauseSpeaking(at boundary:AVSpeechBoundary)->Bool{
    guard !isPaused,Self.pending.first?.owner === self else{return false}
    isPaused=true
    return true
  }
  @discardableResult func continueSpeaking()->Bool{
    guard isPaused,Self.pending.first?.owner === self else{return false}
    isPaused=false
    return true
  }
  func speak(_ utterance:AVSpeechUtterance){
    guard Self.pending.count<32,!utterance.speechString.isEmpty,utterance.speechString.utf8.count<=8192 else{
      delegate?.speechSynthesizer(self,didCancel:utterance)
      return
    }
    Self.sequence &+= 1
    Self.pending.append(Request(owner:self,utterance:utterance,id:Self.sequence))
    SwiftUI.emitSpeechRequest=Self.emitNext
  }
  @discardableResult func stopSpeaking(at boundary:AVSpeechBoundary)->Bool{
    isPaused=false
    let removed=Self.pending.filter{$0.owner === self}
    Self.pending.removeAll{$0.owner === self}
    for item in removed{delegate?.speechSynthesizer(self,didCancel:item.utterance)}
    return !removed.isEmpty
  }
  private static func emitNext(){
    guard let first=pending.first else{SwiftUI.emitSpeechRequest=nil;return}
    let utterance=first.utterance,owner=first.owner
    let header="speech \(utterance.rate) \(utterance.pitchMultiplier) \(utterance.volume) \(utterance.postUtteranceDelay) \(utterance.voice?.language ?? "")"
    let request=header+" \(first.id) "+(owner.isPaused ? "paused":"playing")
    SwiftUI.PocketElement(.effect,request+"\0"+utterance.speechString){event in
      guard pending.first?.id==first.id else{return}
      if event.x==1{
        owner.delegate?.speechSynthesizer(owner,didStart:utterance)
      }else{
        owner.isPaused=false
        pending.removeFirst()
        if event.x==2{owner.delegate?.speechSynthesizer(owner,didFinish:utterance)}
        else{owner.delegate?.speechSynthesizer(owner,didCancel:utterance)}
      }
    }.emit(0,SwiftUI.path(0xf000_0000_0000_0015,first.id))
  }
}

// No microphone access in the browser compiler. Take the app's normal
// denied-permission branch, even if it initializes the recorder eagerly.
let AVFormatIDKey="AVFormatIDKey",AVSampleRateKey="AVSampleRateKey"
let AVNumberOfChannelsKey="AVNumberOfChannelsKey",AVEncoderAudioQualityKey="AVEncoderAudioQualityKey"
let kAudioFormatAppleLossless:UInt32=0x616c6163
enum AVAudioQuality:Int{case min=0,low=32,medium=64,high=96,max=127}
final class AVAudioRecorder{
  var isMeteringEnabled=false
  var isRecording:Bool{false}
  init(url:URL,settings:[String:Any])throws{throw PreviewAudioError.unavailable}
  @discardableResult func record()->Bool{false}
  func stop(){}
  func updateMeters(){}
  func averagePower(forChannel channel:Int)->Float{-160}
  func peakPower(forChannel channel:Int)->Float{-160}
}
