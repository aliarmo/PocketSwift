#sourceLocation(file:"PocketSwift+WidgetCenter.swift",line:1)
// Record invalidations in this worker. There is no real device widget.
final class WidgetCenter {
  static let shared=WidgetCenter()
  private(set) var invalidated=Set<String>()
  func reloadTimelines(ofKind kind:String){invalidated.insert(kind)}
  func reloadAllTimelines(){invalidated=["*"]}

func getCurrentConfigurations(_ completion:@escaping(Result<[WidgetInfo],Swift.Error>)->Void){
    DispatchQueue.main.async{completion(.success([]))}
  }
}
struct WidgetInfo{let kind:String}
protocol TimelineEntry {var date:Date{get}}
enum WidgetRenderingMode{case fullColor,accented,vibrant}
extension EnvironmentValues{
  var widgetRenderingMode:WidgetRenderingMode{.fullColor}
}
enum ContainerBackgroundPlacement{case widget,navigation,navigationSplitView}
extension View{
  func widgetURL(_ url:URL?)->some View{self}
  func containerBackground(for placement:ContainerBackgroundPlacement,@ViewBuilder content:()->Group)->some View{
    background(content:content)
  }
}
