#sourceLocation(file:"PocketSwift+Safari.swift",line:1)
// Share the native view bridge with the read-only WebKit renderer. No
// embedded browser profile, outbound navigation or executable web content.
final class SFSafariViewController:UIViewController {
  final class Configuration {
    var entersReaderIfAvailable=false
    var barCollapsingEnabled=true
  }
  enum DismissButtonStyle {case done,close,cancel}
  var dismissButtonStyle:DismissButtonStyle = .done
  var preferredControlTintColor:UIColor?
  var preferredBarTintColor:UIColor?
  let configuration:Configuration
  override init(){configuration=Configuration();super.init()}
  init(url:URL,configuration:Configuration=Configuration()){
    self.configuration=configuration
    super.init()
    let article=WKWebView()
    article.load(URLRequest(url:url))
    view=article
  }
  override func preview()->PocketElement{
    let title=dismissButtonStyle == .close ? "Close" : dismissButtonStyle == .cancel ? "Cancel" : "Done"
    return PocketElement(.effect,"hosting",PocketReader(title:title,content:view.preview()))
  }
}
private struct PocketReader:View {
  @Environment(\.dismiss) private var dismiss
  let title:String
  let content:PocketElement
  var body:some View{
    VStack(spacing:0){
      HStack{SwiftUI.SheetDismissButton(title:title,action:{dismiss()});Spacer()}.padding()
      content
    }
  }
}
