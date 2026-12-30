#sourceLocation(file:"PocketSwift+Activities.swift",line:1)
// Each WebAssembly instance owns its activities and streams. Delivery is
// local to the preview. No device push token, system task or network service.
protocol ActivityAttributes:Codable {
  associatedtype ContentState:Codable,Hashable
}
struct ActivityContent<State:Codable & Hashable>:Codable,Hashable {
  let state:State
  let staleDate:Date?
  let relevanceScore:Double
  init(state:State,staleDate:Date?,relevanceScore:Double=0){
    self.state=state;self.staleDate=staleDate;self.relevanceScore=relevanceScore
  }
}
enum ActivityState:String,Codable,Hashable {case pending,active,stale,ended,dismissed}
enum ActivityUIDismissalPolicy {case immediate,`default`,after(Date)}
struct PushType {static let token=Self()}
struct ActivityAuthorizationInfo {
  let areActivitiesEnabled=true
  let frequentPushesEnabled=false
  var activityEnablementUpdates:AsyncStream<Bool>{AsyncStream{$0.yield(true);$0.finish()}}
  var frequentPushEnablementUpdates:AsyncStream<Bool>{AsyncStream{$0.yield(false);$0.finish()}}
}

private final class ActivityChannel<Value> {
  private var listeners=[UUID:AsyncStream<Value>.Continuation]()
  func stream(current:Value?=nil,finished:Bool=false)->AsyncStream<Value>{
    AsyncStream(bufferingPolicy:.bufferingNewest(32)){continuation in
      if let current{continuation.yield(current)}
      if finished{continuation.finish();return}
      let key=UUID()
      listeners[key]=continuation
      continuation.onTermination={ [weak self] _ in self?.listeners[key]=nil }
    }
  }
  func publish(_ value:Value){for stream in listeners.values{stream.yield(value)}}
  func finish(){
    let current=listeners
    listeners.removeAll()
    for stream in current.values{stream.finish()}
  }
}
private protocol LiveRecord:AnyObject {
  var id:String{get}
  var activityState:ActivityState{get}
  var rank:Double{get}
  var hasWidget:Bool{get}
  func view(_ style:ActivityPreviewStyle)->Group
}
private enum LiveRecords{
  static var records=[any LiveRecord]()
  static var channels=[ObjectIdentifier:Any]()
  static var widgets=[ObjectIdentifier:Any]()
  static var expanded:String?
  static var showingLockScreen=false
  private static func open(_ item:any LiveRecord,_ label:String,minimal:Bool)->some View{
    Button(action:{expanded=item.id;showingLockScreen=false}){
      item.view(.dynamicIsland(minimal ? .minimal:.compact))
    }.buttonStyle(.plain).accessibilityLabel(label)
  }
  static func emit(){
    guard !records.isEmpty else{return}
    let previous=environmentValues.colorScheme
    environmentValues.colorScheme = .dark
    defer{environmentValues.colorScheme=previous}
    let ordered=records.count>1 ? records.sorted{$0.rank>$1.rank}:records
    let index=expanded.flatMap{id in ordered.firstIndex{$0.id==id}}
    let item=ordered[index ?? 0]
    let active=ordered.prefix{$0.rank>=0}
    let style:ActivityPreviewStyle=showingLockScreen ? .content : .dynamicIsland(.expanded)
    let mode=index != nil ? "expanded":active.count>1 ? "minimal":"compact"
    let body=Group{
      if let index{
        VStack(spacing:10){
          item.view(style).id(item.id)
          HStack{
            if item.hasWidget{
              Button(showingLockScreen ? "Dynamic Island" : "Lock Screen"){
                showingLockScreen.toggle()
              }
            }
            Spacer()
            if ordered.count>1{
              Button("Next Activity"){
                expanded=ordered[(index+1)%ordered.count].id
              }
              Spacer()
            }
            Button("Collapse"){expanded=nil}
              .accessibilityLabel("Collapse Live Activity")
          }.buttonStyle(.plain).font(.caption).foregroundStyle(.secondary)
        }
      }else if active.count>1{
        HStack(spacing:5){
          open(active[0],"Expand Live Activity 1",minimal:true)
          open(active[1],"Expand Live Activity 2",minimal:true)
        }
      }else{
        open(item,"Expand Live Activity",minimal:false)
      }
    }
    PocketElement(.effect,"liveActivity "+mode,body).emit(0,0xf000_0000_0000_0007)
  }
}

final class Activity<Attributes:ActivityAttributes>:Identifiable,LiveRecord {
  typealias ContentState=Attributes.ContentState
  typealias Content=ActivityContent<ContentState>
  private enum Failure:Swift.Error{case limit,tooLarge}
  let id=UUID().uuidString
  let attributes:Attributes
  private(set) var content:Content
  private(set) var activityState=ActivityState.active
  private let stateChanges=ActivityChannel<ActivityState>()
  private let contentChanges=ActivityChannel<Content>()
  private var deadline:SwiftUI.Timer?
  private init(attributes:Attributes,content:Content){
    self.attributes=attributes
    self.content=content
  }
  private static var channel:ActivityChannel<Activity>{
    let key=ObjectIdentifier(Attributes.self)
    if let events=LiveRecords.channels[key] as? ActivityChannel<Activity>{return events}
    let events=ActivityChannel<Activity>()
    LiveRecords.channels[key]=events
    return events
  }
  private var active:Bool{activityState == .active || activityState == .stale}
  fileprivate var rank:Double{active ? max(0,content.relevanceScore) : -1}
  static var activities:[Activity]{
    LiveRecords.records.compactMap{$0 as? Activity}.filter(\.active)
  }
  static var activityUpdates:AsyncStream<Activity>{channel.stream()}
  var activityStateUpdates:AsyncStream<ActivityState>{
    stateChanges.stream(current:activityState,finished:activityState == .dismissed)
  }
  var contentUpdates:AsyncStream<Content>{contentChanges.stream(current:content,finished:!active)}
  var contentState:ContentState{content.state}
  var pushToken:Data?{nil}
  var pushTokenUpdates:AsyncStream<Data>{AsyncStream{$0.finish()}}
  static func request(attributes:Attributes,contentState:ContentState,pushType:PushType?=nil)throws->Activity{
    try request(attributes:attributes,content:.init(state:contentState,staleDate:nil),pushType:pushType)
  }
  private static func validate(_ attributes:Attributes,_ content:Content)throws{
    let coder=JSONEncoder()
    guard content.relevanceScore.isFinite,
      try coder.encode(attributes).count+coder.encode(content.state).count<=4096 else{throw Failure.tooLarge}
  }
  static func request(attributes:Attributes,content:Content,pushType:PushType?=nil)throws->Activity{
    guard LiveRecords.records.count<16 else{throw Failure.limit}
    try validate(attributes,content)
    let item=Activity(attributes:attributes,content:content)
    LiveRecords.records.insert(item,at:0)
    SwiftUI.emitLiveActivities=LiveRecords.emit
    item.armStaleDate()
    channel.publish(item)
    return item
  }
  private func transition(_ state:ActivityState){
    guard state != activityState else{return}
    activityState=state
    stateChanges.publish(state)
  }
  private func armStaleDate(){
    deadline?.invalidate()
    guard let date=content.staleDate else{transition(.active);return}
    let remaining=date.timeIntervalSinceNow
    guard remaining>0 else{transition(.stale);return}
    transition(.active)
    deadline=SwiftUI.Timer.scheduledTimer(withTimeInterval:remaining,repeats:false){[weak self] _ in
      self?.transition(.stale)
    }
  }
  func update(_ content:Content)async{
    guard active,(try? Self.validate(attributes,content)) != nil else{return}
    self.content=content
    contentChanges.publish(content)
    armStaleDate()
  }
  func update(using state:ContentState)async{await update(.init(state:state,staleDate:nil))}
  func end(using state:ContentState?,dismissalPolicy:ActivityUIDismissalPolicy = .default)async{
    await end(state.map{Content(state:$0,staleDate:nil)},dismissalPolicy:dismissalPolicy)
  }
  func end(_ content:Content?=nil,dismissalPolicy:ActivityUIDismissalPolicy = .default)async{
    guard active else{return}
    deadline?.invalidate()
    if let content,(try? Self.validate(attributes,content)) != nil {self.content=content;contentChanges.publish(content)}
    contentChanges.finish()
    transition(.ended)
    let remaining:TimeInterval
    switch dismissalPolicy{
    case .immediate:remaining=0
    case .default:remaining=4*3600
    case .after(let date):remaining=min(4*3600,date.timeIntervalSinceNow)
    }
    guard remaining>0 else{dismiss();return}
    deadline=SwiftUI.Timer.scheduledTimer(withTimeInterval:remaining,repeats:false){[weak self] _ in self?.dismiss()}
  }
  private func dismiss(){
    deadline?.invalidate()
    LiveRecords.records.removeAll{$0.id==id}
    if LiveRecords.expanded==id{LiveRecords.expanded=nil}
    transition(.dismissed)
    stateChanges.finish()
    if LiveRecords.records.isEmpty{SwiftUI.emitLiveActivities=nil}
  }
}

// Reuse the extension's actual view builders. Only the type-indexed
// configuration lives for the whole session. Views are evaluated lazily.
struct ActivityViewContext<Attributes:ActivityAttributes> {
  let attributes:Attributes
  let state:Attributes.ContentState
  let isStale:Bool
  let activityID:String
}
enum DynamicIslandPreviewViewKind {case compact,expanded,minimal}
enum ActivityPreviewStyle {case content,dynamicIsland(DynamicIslandPreviewViewKind)}

protocol WidgetConfiguration {func installActivityViews()}
protocol Widget {
  associatedtype Body:WidgetConfiguration
  var body:Body{get}
}
protocol WidgetBundle {
  associatedtype Body:Widget
  @WidgetBundleBuilder var body:Body{get}
}
struct PocketWidgetGroup:Widget,WidgetConfiguration {
  let widgets:[any Widget]
  var body:Self{self}
  func installActivityViews(){
    for widget in widgets{widget.body.installActivityViews()}
  }
}
@resultBuilder enum WidgetBundleBuilder {
  static func buildBlock(_ widgets:any Widget...)->PocketWidgetGroup{.init(widgets:widgets)}
  static func buildOptional(_ content:PocketWidgetGroup?)->PocketWidgetGroup{content ?? .init(widgets:[])}
  static func buildEither(first:PocketWidgetGroup)->PocketWidgetGroup{first}
  static func buildEither(second:PocketWidgetGroup)->PocketWidgetGroup{second}
}
enum DynamicIslandExpandedRegionPosition {case leading,trailing,center,bottom}
struct DynamicIslandExpandedRegion {
  let position:DynamicIslandExpandedRegionPosition
  let priority:Double
  let content:()->Group
  init(_ position:DynamicIslandExpandedRegionPosition,priority:Double=0,@ViewBuilder content:@escaping ()->Group){
    self.position=position;self.priority=priority;self.content=content
  }
}
struct DynamicIslandExpandedContent<Content:View> {
  fileprivate let regions:[DynamicIslandExpandedRegion]
}
@resultBuilder enum DynamicIslandExpandedContentBuilder {
  static func buildExpression<C:View>(_ content:DynamicIslandExpandedContent<C>)->[DynamicIslandExpandedRegion]{content.regions}
  static func buildArray(_ components:[[DynamicIslandExpandedRegion]])->[DynamicIslandExpandedRegion]{components.flatMap{$0}}
  static func buildFinalResult(_ components:[DynamicIslandExpandedRegion])->DynamicIslandExpandedContent<Group>{.init(regions:components)}
  static func buildBlock(_ rows:[DynamicIslandExpandedRegion]...)->[DynamicIslandExpandedRegion]{rows.flatMap{$0}}
  static func buildExpression(_ region:DynamicIslandExpandedRegion)->[DynamicIslandExpandedRegion]{[region]}
  static func buildOptional(_ content:[DynamicIslandExpandedRegion]?)->[DynamicIslandExpandedRegion]{content ?? []}
  static func buildEither(first:[DynamicIslandExpandedRegion])->[DynamicIslandExpandedRegion]{first}
  static func buildEither(second:[DynamicIslandExpandedRegion])->[DynamicIslandExpandedRegion]{second}
}
struct DynamicIsland {
  let expanded:()->[DynamicIslandExpandedRegion]
  let leading:()->Group
  let trailing:()->Group
  let minimal:()->Group
  private var keyline:Color?
  init<C:View>(@DynamicIslandExpandedContentBuilder expanded:@escaping ()->DynamicIslandExpandedContent<C>,
       @ViewBuilder compactLeading:@escaping ()->Group,
       @ViewBuilder compactTrailing:@escaping ()->Group,
       @ViewBuilder minimal:@escaping ()->Group){
    self.expanded={expanded().regions};leading=compactLeading;trailing=compactTrailing;self.minimal=minimal
  }
  func keylineTint(_ color:Color?)->Self{var copy=self;copy.keyline=color;return copy}
  func widgetURL(_ url:URL?)->Self{self}
  private func region(_ values:[DynamicIslandExpandedRegion],_ position:DynamicIslandExpandedRegionPosition)->Group{
    Group(values.filter{$0.position==position}.map{$0.content()})
  }
  func render(_ kind:DynamicIslandPreviewViewKind)->Group{
    switch kind {
    case .minimal:return minimal()
    case .compact:
      return Group{HStack(spacing:5){leading();Spacer();trailing()}}
    case .expanded:
      let values=expanded()
      return Group{
        VStack(spacing:8){
          HStack{region(values,.leading);Spacer();region(values,.trailing)}
          region(values,.center)
          region(values,.bottom)
        }
      }
    }
  }
}
private enum StaleWidget:EnvironmentKey{static let defaultValue=false}
private extension EnvironmentValues{
  var staleWidget:Bool{
    get{self[StaleWidget.self]}
    set{self[StaleWidget.self]=newValue}
  }
}
private struct InvalidatableWidget:View{
  let content:AnyView
  let enabled:Bool
  @Environment(\.staleWidget) var stale
  var body:some View{content.redacted(reason:enabled && stale ? .invalidated:[])}
}
extension View{
  func invalidatableContent(_ invalidatable:Bool=true)->some View{
    InvalidatableWidget(content:AnyView(self),enabled:invalidatable)
  }
}
struct ActivityConfiguration<Attributes:ActivityAttributes>:WidgetConfiguration {
  typealias Context=ActivityViewContext<Attributes>
  private let lockScreen:(Context)->Group
  private let island:(Context)->DynamicIsland
  init(for type:Attributes.Type,@ViewBuilder content:@escaping(Context)->Group,
       dynamicIsland:@escaping(Context)->DynamicIsland){
    lockScreen=content;island=dynamicIsland
  }
  func installActivityViews(){LiveRecords.widgets[ObjectIdentifier(Attributes.self)]=self}
  fileprivate func view(_ context:Context,_ style:ActivityPreviewStyle)->Group{
    let body:Group
    switch style {
    case .content:body=lockScreen(context)
    case .dynamicIsland(let kind):body=island(context).render(kind)
    }
    return Group([body.environment(\.staleWidget,context.isStale)])
  }
}
extension ActivityAttributes {
  func previewContext(_ state:ContentState,viewKind:ActivityPreviewStyle)->Group{
    let config=LiveRecords.widgets[ObjectIdentifier(Self.self)] as? ActivityConfiguration<Self>
    return config?.view(.init(attributes:self,state:state,isStale:false,activityID:""),viewKind) ?? Group([])
  }
}
extension Activity {
  private var widget:ActivityConfiguration<Attributes>?{
    LiveRecords.widgets[ObjectIdentifier(Attributes.self)] as? ActivityConfiguration<Attributes>
  }
  fileprivate var hasWidget:Bool{widget != nil}
  fileprivate func view(_ style:ActivityPreviewStyle)->Group{
    if let widget{
      return widget.view(.init(attributes:attributes,state:content.state,isStale:activityState == .stale,activityID:id),style)
    }
    // An app-only import still lets the developer inspect its local state.
    let name=String(describing:Attributes.self).replacingOccurrences(of:"Attributes",with:"")
    let label=activityState.rawValue.capitalized
    if case .dynamicIsland(.minimal)=style{
      return Group{Text(String(name.prefix(3))).font(.caption)}
    }
    if case .dynamicIsland(.compact)=style{
      return Group{
        HStack(spacing:6){
          Circle().fill(activityState == .active ? Color.green:Color.orange).frame(width:7,height:7)
          Text(name).lineLimit(1)
          Spacer()
          Text(label).font(.caption2)
        }.font(.caption)
      }
    }
    let fields=[Mirror(reflecting:content.state),Mirror(reflecting:attributes)].flatMap{item in
      item.children.prefix(8).compactMap{child->String? in
        guard let key=child.label else{return nil}
        return "\(key) · \(String(describing:child.value).prefix(120))"
      }
    }
    return Group{
      VStack(alignment:.leading,spacing:5){
        Text("\(name) · \(label)").font(.headline)
        ForEach(fields.indices,id:\.self){index in Text(fields[index]).font(.caption).lineLimit(2)}
      }
    }
  }
}
extension View{
  func activityBackgroundTint(_ color:Color?)->some View{background(color ?? .clear)}
  func activitySystemActionForegroundColor(_ color:Color?)->Self{self}
}
