#sourceLocation(file:"PocketSwift+AudioEngine.swift",line:1)
typealias AVAudioFrameCount=UInt32
typealias AVAudioFramePosition=Int64
typealias AVAudioChannelCount=UInt32
typealias AVAudioPacketCount=UInt32

@_extern(wasm,module:"pocket_audio",name:"wave")
private func readWave(_ data:UnsafePointer<UInt8>?,_ bytes:Int,_ start:UInt32,_ count:UInt32,
                      _ destination:UnsafeMutablePointer<Float>?,_ stride:UInt32,
                      _ metadata:UnsafeMutablePointer<UInt32>)->Int32
@_extern(wasm,module:"pocket_audio",name:"schedule")
private func playPCM(_ node:UInt32,_ version:UInt32,_ data:UnsafePointer<Float>,_ frames:UInt32,
                     _ stride:UInt32,_ channels:UInt32,_ rate:Double,_ start:Double,_ gain:Double,
                     _ options:UInt32)
@_extern(wasm,module:"pocket_audio",name:"cancel")
private func cancelPCM(_ node:UInt32)

struct AVAudioFormat:Equatable {
  let sampleRate:Double
  let channelCount:AVAudioChannelCount
  var isInterleaved:Bool{false}
  init?(standardFormatWithSampleRate rate:Double,channels:AVAudioChannelCount){
    guard (1...384000).contains(rate),(1...8).contains(channels) else{return nil}
    sampleRate=rate
    channelCount=channels
  }
}
private var nextAudioVersion:UInt32=0
private func audioVersion()->UInt32{nextAudioVersion &+= 1;return nextAudioVersion}

class AVAudioBuffer {
  let format:AVAudioFormat
  fileprivate init(format:AVAudioFormat){self.format=format}
}
final class AVAudioPCMBuffer:AVAudioBuffer {
  let frameCapacity:AVAudioFrameCount
  var frameLength:AVAudioFrameCount=0{
    didSet{frameLength=min(frameLength,frameCapacity);version=audioVersion()}
  }
  fileprivate let samples:UnsafeMutablePointer<Float>
  private let pointers:UnsafeMutablePointer<UnsafeMutablePointer<Float>>
  fileprivate var version=audioVersion()
  var floatChannelData:UnsafePointer<UnsafeMutablePointer<Float>>?{
    version=audioVersion()
    return UnsafePointer(pointers)
  }
  var stride:Int{1}
  init?(pcmFormat format:AVAudioFormat,frameCapacity capacity:AVAudioFrameCount){
    guard capacity>0,capacity<=8388608/format.channelCount else{return nil}
    let channels=Int(format.channelCount),count=Int(capacity)*channels
    frameCapacity=capacity
    samples = .allocate(capacity:count)
    samples.initialize(repeating:0,count:count)
    pointers = .allocate(capacity:channels)
    for c in 0..<channels{pointers.advanced(by:c).initialize(to:samples.advanced(by:c*Int(capacity)))}
    super.init(format:format)
  }
  deinit{
    pointers.deinitialize(count:Int(format.channelCount))
    pointers.deallocate()
    samples.deinitialize(count:Int(frameCapacity)*Int(format.channelCount))
    samples.deallocate()
  }
}
final class AVAudioFile {
  let url:URL
  let processingFormat:AVAudioFormat
  var fileFormat:AVAudioFormat{processingFormat}
  let length:AVAudioFramePosition
  var framePosition:AVAudioFramePosition=0
  private let bytes:Data
  init(forReading url:URL)throws{
    guard url.isFileURL else{throw PreviewAudioError.unavailable}
    let bytes=try Data(contentsOf:url)
    var metadata=[UInt32](repeating:0,count:4)
    let ok=bytes.withUnsafeBytes{raw in
      readWave(raw.bindMemory(to:UInt8.self).baseAddress,raw.count,0,0,nil,0,&metadata)
    }
    guard ok==1,let format=AVAudioFormat(standardFormatWithSampleRate:Double(metadata[0]),channels:metadata[1])
      else{throw PreviewAudioError.unavailable}
    self.url=url
    self.bytes=bytes
    processingFormat=format
    length=Int64(metadata[2])
  }
  func read(into buffer:AVAudioPCMBuffer)throws{try read(into:buffer,frameCount:buffer.frameCapacity)}
  func read(into buffer:AVAudioPCMBuffer,frameCount:AVAudioFrameCount)throws{
    guard processingFormat==buffer.format,let start=UInt32(exactly:framePosition),
      frameCount<=buffer.frameCapacity else{throw PreviewAudioError.unavailable}
    var metadata=[UInt32](repeating:0,count:4)
    let ok=bytes.withUnsafeBytes{raw in
      readWave(raw.bindMemory(to:UInt8.self).baseAddress,raw.count,start,frameCount,
               buffer.samples,buffer.frameCapacity,&metadata)
    }
    guard ok==1 else{throw PreviewAudioError.unavailable}
    buffer.frameLength=metadata[3]
    framePosition+=Int64(metadata[3])
  }
}

enum AVAudioConverterInputStatus {case haveData,noDataNow,endOfStream}
enum AVAudioConverterOutputStatus {case haveData,inputRanDry,endOfStream,error}
final class AVAudioConverter {
  let inputFormat:AVAudioFormat
  let outputFormat:AVAudioFormat
  init?(from source:AVAudioFormat,to target:AVAudioFormat){inputFormat=source;outputFormat=target}
  func convert(to output:AVAudioPCMBuffer,from input:AVAudioPCMBuffer)throws{
    guard input.format==inputFormat,output.format==outputFormat else{throw PreviewAudioError.unavailable}
    let ratio=inputFormat.sampleRate/outputFormat.sampleRate
    let length=Int(input.frameLength)
    let frames=Int(min(Double(output.frameCapacity),ceil(Double(length)/ratio)))
    output.frameLength=UInt32(frames)
    guard frames>0 else{return}
    let channels=Int(inputFormat.channelCount)
    let inputStride=Int(input.frameCapacity)
    for c in 0..<Int(outputFormat.channelCount){
      let destination=output.samples.advanced(by:c*Int(output.frameCapacity))
      let first=outputFormat.channelCount==1 ? 0:min(c,channels-1)
      let last=outputFormat.channelCount==1 ? channels-1:first
      for i in 0..<frames{
        let index=Double(i)*ratio
        let lo=min(length-1,Int(index)),hi=min(lo+1,length-1)
        let fraction=Float(index-Double(lo))
        var sample:Float=0
        for channel in first...last{
          let src=input.samples.advanced(by:inputStride*channel)
          sample+=src[lo]+fraction*(src[hi]-src[lo])
        }
        destination[i]=sample/Float(last-first+1)
      }
    }
  }
  @discardableResult func convert(to result:AVAudioBuffer,error:UnsafeMutablePointer<NSError?>?,
      withInputFrom input:(AVAudioPacketCount,UnsafeMutablePointer<AVAudioConverterInputStatus>)->AVAudioBuffer?)->AVAudioConverterOutputStatus{
    guard let result=result as? AVAudioPCMBuffer else{return .error}
    var state=AVAudioConverterInputStatus.noDataNow
    guard let buffer=input(result.frameCapacity,&state) as? AVAudioPCMBuffer,state == .haveData
      else{return state == .endOfStream ? .endOfStream:.inputRanDry}
    do{try convert(to:result,from:buffer);return .haveData}
    catch let failure{error?.pointee=failure as NSError;return .error}
  }
}

struct AVAudioTime {
  let sampleTime:AVAudioFramePosition
  let sampleRate:Double
  let hostTime:UInt64
  let isHostTimeValid:Bool
  var isSampleTimeValid:Bool{sampleRate>0}
  static func hostTime(forSeconds seconds:TimeInterval)->UInt64{
    UInt64(exactly:(max(0,seconds)*1e9).rounded()) ?? 0
  }
  static func seconds(forHostTime value:UInt64)->TimeInterval{Double(value)*1e-9}
  init(sampleTime:AVAudioFramePosition,atRate rate:Double){
    self.sampleTime=sampleTime;sampleRate=rate;hostTime=0;isHostTimeValid=false
  }
  init(hostTime:UInt64,sampleTime:AVAudioFramePosition=0,atRate rate:Double=0){
    self.hostTime=hostTime;self.sampleTime=sampleTime;sampleRate=rate;isHostTimeValid=true
  }
}
class AVAudioNode {
  fileprivate weak var engine:AVAudioEngine?
  fileprivate var format=AVAudioFormat(standardFormatWithSampleRate:44100,channels:2)!
  func outputFormat(forBus index:UInt32)->AVAudioFormat{format}
  func inputFormat(forBus index:UInt32)->AVAudioFormat{format}
  var lastRenderTime:AVAudioTime?{
    guard engine?.isRunning==true else{return nil}
    let now=SwiftUI.uptime()
    return AVAudioTime(hostTime:AVAudioTime.hostTime(forSeconds:now),
        sampleTime:Int64((now*format.sampleRate).rounded()),atRate:format.sampleRate)
  }
}
final class AVAudioMixerNode:AVAudioNode {var outputVolume:Float=1}
final class AVAudioOutputNode:AVAudioNode {var presentationLatency:TimeInterval{0}}
final class AVAudioEngine {
  let mainMixerNode=AVAudioMixerNode()
  let outputNode=AVAudioOutputNode()
  private(set) var isRunning=false
  private var nodes=[AVAudioNode]()
  init(){mainMixerNode.engine=self;outputNode.engine=self}
  func attach(_ node:AVAudioNode){
    if node.engine===self{return}
    node.engine?.detach(node)
    nodes.append(node)
    node.engine=self
  }
  func detach(_ node:AVAudioNode){
    guard node.engine===self else{return}
    (node as? AVAudioPlayerNode)?.stop()
    node.engine=nil
    nodes.removeAll{$0===node}
  }
  func connect(_ source:AVAudioNode,to target:AVAudioNode,format:AVAudioFormat?){
    if let format{source.format=format}
  }
  func prepare(){}
  func start()throws{
    guard !isRunning else{return}
    isRunning=true
    for case let player as AVAudioPlayerNode in nodes where player.isPlaying{player.flush()}
  }
  func pause(){isRunning=false;for case let player as AVAudioPlayerNode in nodes{player.pause()}}
  func stop(){isRunning=false;for case let player as AVAudioPlayerNode in nodes{player.stop()}}
  func reset(){for case let player as AVAudioPlayerNode in nodes{player.stop()}}
}
struct AVAudioPlayerNodeBufferOptions:OptionSet {
  let rawValue:UInt32
  static let loops=Self(rawValue:1),interrupts=Self(rawValue:2),interruptsAtLoop=Self(rawValue:4)
}
final class AVAudioPlayerNode:AVAudioNode {
  private let id=audioVersion()
  private(set) var isPlaying=false
  var volume:Float=1
  private var origin:TimeInterval=0
  private var offset:TimeInterval=0
  private var cursor:TimeInterval=0
  private var generation:UInt32=0
  private struct Item{
    let buffer:AVAudioPCMBuffer
    let time:AVAudioTime?
    let options:AVAudioPlayerNodeBufferOptions
    let completion:(()->Void)?
  }
  private var waiting=[Item]()
  deinit{cancelPCM(id)}
  func play(){
    guard !isPlaying else{return}
    origin=SwiftUI.uptime()-offset
    isPlaying=true
    flush()
  }
  fileprivate func flush(){
    guard isPlaying,engine?.isRunning==true else{return}
    let batch=waiting
    waiting=[]
    for item in batch{submit(item)}
  }
  func pause(){
    if isPlaying{offset=max(0,SwiftUI.uptime()-origin)}
    isPlaying=false
    cursor=offset
    generation &+= 1
    cancelPCM(id)
  }
  func stop(){
    pause()
    offset=0;cursor=0
    waiting.removeAll()
  }
  func nodeTime(forPlayerTime time:AVAudioTime)->AVAudioTime?{
    guard isPlaying,time.isSampleTimeValid else{return nil}
    let start=origin+Double(time.sampleTime)/time.sampleRate
    return AVAudioTime(hostTime:AVAudioTime.hostTime(forSeconds:start),
      sampleTime:Int64(exactly:(start*format.sampleRate).rounded()) ?? 0,atRate:format.sampleRate)
  }
  func playerTime(forNodeTime time:AVAudioTime)->AVAudioTime?{
    guard isPlaying else{return nil}
    let timestamp=time.isHostTimeValid ? AVAudioTime.seconds(forHostTime:time.hostTime):Double(time.sampleTime)/time.sampleRate
    let frames=(max(0,timestamp-origin)*format.sampleRate).rounded()
    guard let position=Int64(exactly:frames) else{return nil}
    return AVAudioTime(hostTime:time.hostTime,sampleTime:position,atRate:format.sampleRate)
  }
  func scheduleBuffer(_ buffer:AVAudioPCMBuffer,at when:AVAudioTime?=nil,
      options:AVAudioPlayerNodeBufferOptions=[],completionHandler:(()->Void)?=nil){
    let item=Item(buffer:buffer,time:when,options:options,completion:completionHandler)
    if options.contains(.interrupts){waiting.removeAll()}
    if isPlaying && engine?.isRunning==true{submit(item)}
    else if waiting.count<256{waiting.append(item)}
  }
  private func submit(_ item:Item){
    let buffer=item.buffer
    let now=SwiftUI.uptime()
    var start=item.options.contains(.interrupts) ? now:max(now,origin+cursor)
    if let time=item.time{
      if time.isSampleTimeValid{start=origin+Double(time.sampleTime)/time.sampleRate}
      else if time.isHostTimeValid{start=AVAudioTime.seconds(forHostTime:time.hostTime)}
    }
    if item.options.contains(.interrupts){generation &+= 1}
    let rate=buffer.format.sampleRate
    let duration=Double(buffer.frameLength)/rate
    cursor=max(now,start)-origin+duration
    let gain=volume*(engine?.mainMixerNode.outputVolume ?? 1)
    playPCM(id,buffer.version,buffer.samples,buffer.frameLength,buffer.frameCapacity,
            buffer.format.channelCount,rate,start,Double(gain),item.options.rawValue)
    if let completion=item.completion,!item.options.contains(.loops){
      let version=generation
      SwiftUI.DispatchQueue.main.asyncAfter(deadline:.now()+max(0,start-now+duration)){[weak self] in
        if self?.generation==version{completion()}
      }
    }
  }
}
