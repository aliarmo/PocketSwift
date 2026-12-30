#sourceLocation(file:"PocketSwift+MediaPlayer.swift",line:1)
// Local metadata only. No browser media session, global keyboard listeners
// or device media library connections are installed.
let MPMediaItemPropertyTitle="title",MPMediaItemPropertyArtist="artist"
let MPMediaItemPropertyAlbumTitle="albumTitle",MPMediaItemPropertyArtwork="artwork"
let MPMediaItemPropertyPlaybackDuration="playbackDuration"
let MPNowPlayingInfoPropertyIsLiveStream="isLiveStream"
let MPNowPlayingInfoPropertyPlaybackRate="playbackRate"
let MPNowPlayingInfoPropertyElapsedPlaybackTime="elapsedPlaybackTime"
let MPNowPlayingInfoPropertyDefaultPlaybackRate="defaultPlaybackRate"
enum MPNowPlayingPlaybackState{case unknown,playing,paused,stopped,interrupted}
final class MPNowPlayingInfoCenter{
  private static let center=MPNowPlayingInfoCenter()
  static func `default`()->MPNowPlayingInfoCenter{center}
  var playbackState=MPNowPlayingPlaybackState.unknown
  var nowPlayingInfo:[String:Any]?
}
final class MPMediaItemArtwork{
  let bounds:CGRect
  private let imageForSize:(CGSize)->UIImage
  init(boundsSize:CGSize,requestHandler:@escaping (CGSize)->UIImage){
    bounds=CGRect(origin:.zero,size:boundsSize)
    imageForSize=requestHandler
  }
  func image(at size:CGSize)->UIImage?{imageForSize(size)}
}
enum MPRemoteCommandHandlerStatus{case success,noSuchContent,noActionableNowPlayingItem,deviceNotFound,commandFailed}
class MPRemoteCommandEvent {}
final class MPRemoteCommand{
  private final class Token{
    let handler:(MPRemoteCommandEvent)->MPRemoteCommandHandlerStatus
    init(_ handler:@escaping (MPRemoteCommandEvent)->MPRemoteCommandHandlerStatus){self.handler=handler}
  }
  var isEnabled=true
  private var targets=[Token]()
  @discardableResult func addTarget(handler:@escaping (MPRemoteCommandEvent)->MPRemoteCommandHandlerStatus)->Any{
    let token=Token(handler)
    targets.append(token)
    return token
  }
  func removeTarget(_ target:Any?){
    if let token=target as? Token{targets.removeAll{$0 === token}}
    else if target==nil{targets.removeAll()}
  }
}
final class MPRemoteCommandCenter{
  private static let center=MPRemoteCommandCenter()
  static func shared()->MPRemoteCommandCenter{center}
  let playCommand=MPRemoteCommand(),pauseCommand=MPRemoteCommand(),stopCommand=MPRemoteCommand()
  let togglePlayPauseCommand=MPRemoteCommand()
  let nextTrackCommand=MPRemoteCommand(),previousTrackCommand=MPRemoteCommand()
  let changePlaybackPositionCommand=MPRemoteCommand(),seekForwardCommand=MPRemoteCommand(),seekBackwardCommand=MPRemoteCommand()
  let skipForwardCommand=MPRemoteCommand(),skipBackwardCommand=MPRemoteCommand()
}
