import WASILibc
typealias CLLocationDegrees=Double
typealias CLLocationDistance=Double

struct MKCoordinateSpan:Hashable {
  var latitudeDelta:CLLocationDegrees=0
  var longitudeDelta:CLLocationDegrees=0
}
struct MKCoordinateRegion:Hashable {
  var center=CLLocationCoordinate2D(latitude:0,longitude:0)
  var span=MKCoordinateSpan()
}
extension MKCoordinateRegion {
  init(center:CLLocationCoordinate2D,latitudinalMeters:CLLocationDistance,longitudinalMeters:CLLocationDistance) {
    let scale=max(0.0001,cos(center.latitude * .pi / 180))
    self.init(center:center,span:MKCoordinateSpan(latitudeDelta:latitudinalMeters/111320,longitudeDelta:longitudinalMeters/(111320*scale)))
  }
}
struct MapInteractionModes:OptionSet {
  let rawValue:Int
  static let pan=Self(rawValue:1), zoom=Self(rawValue:2)
  static let all:Self=[.pan,.zoom]
}
protocol MKAnnotation:AnyObject {
  var coordinate:CLLocationCoordinate2D{get}
  var title:String?{get}
  var subtitle:String?{get}
}
extension MKAnnotation {
  var title:String?{nil}
  var subtitle:String?{nil}
}
class MKPointAnnotation:NSObject,MKAnnotation{
  var coordinate=CLLocationCoordinate2D(latitude:0,longitude:0)
  var title:String?
  var subtitle:String?
  override init(){super.init()}
  init(__coordinate coordinate:CLLocationCoordinate2D,title:String?=nil,subtitle:String?=nil){
    self.coordinate=coordinate
    self.title=title
    self.subtitle=subtitle
  }
}
protocol MapAnnotationProtocol{
  var coordinate:CLLocationCoordinate2D{get}
  var tint:Color?{get}
}
struct MapMarker:MapAnnotationProtocol {
  let coordinate:CLLocationCoordinate2D
  var tint:Color?=nil
}
typealias MapPin=MapMarker

private struct MapPoint {
  let coordinate:CLLocationCoordinate2D
  let title:String,subtitle:String
  let tint:Color
  init(_ coordinate:CLLocationCoordinate2D,_ title:String?=nil,_ subtitle:String?=nil,_ tint:Color?=nil){
    self.coordinate=coordinate
    self.title=title ?? ""
    self.subtitle=subtitle ?? ""
    self.tint=tint ?? .red
  }
  var record:String{
    func label(_ s:String)->String{
      String(s.prefix(240).map{$0.isNewline || $0 == "\t" ? " ":$0})
    }
    return "\n\(coordinate.latitude)\t\(coordinate.longitude)\t\(tint.rawValue)\t\(label(title))\t\(label(subtitle))"
  }
}
struct Map:Primitive {
  let coordinateRegion:Binding<MKCoordinateRegion>
  let interactionModes:MapInteractionModes
  fileprivate var points=[MapPoint]()
  fileprivate var select:((Int,Bool)->Void)?
  init(coordinateRegion:Binding<MKCoordinateRegion>,interactionModes:MapInteractionModes = .all){
    self.coordinateRegion=coordinateRegion
    self.interactionModes=interactionModes
  }
  init<Items:RandomAccessCollection,Pin:MapAnnotationProtocol>(
    coordinateRegion:Binding<MKCoordinateRegion>,interactionModes:MapInteractionModes = .all,
    annotationItems:Items,annotationContent:(Items.Element)->Pin
  ) where Items.Element:Identifiable{
    self.init(coordinateRegion:coordinateRegion,interactionModes:interactionModes)
    points=annotationItems.prefix(1024).map{item in
      let marker=annotationContent(item)
      return MapPoint(marker.coordinate,nil,nil,marker.tint)
    }
  }
  func emit(_ parent:UInt32,_ key:UInt64) {
    let r=coordinateRegion.wrappedValue
    var data="\(r.center.latitude) \(r.center.longitude) \(r.span.latitudeDelta) \(r.span.longitudeDelta) \(interactionModes.rawValue)"
    for point in points{data+=point.record}
    PocketElement(.map,data){e in
      if e.startX<0 {select?(Int(e.x),e.y>0);return}
      let center=CLLocationCoordinate2D(latitude:e.x,longitude:e.y)
      let span=MKCoordinateSpan(latitudeDelta:e.startX,longitudeDelta:e.startY)
      coordinateRegion.wrappedValue=MKCoordinateRegion(center:center,span:span)
    }.emit(parent,key)
  }
}

struct MKPointOfInterestFilter {
  static let excludingAll = Self(), includingAll = Self()
}
class MKStandardMapConfiguration {
  enum ElevationStyle { case flat, realistic }
  enum EmphasisStyle { case `default`, muted }
  let elevationStyle: ElevationStyle
  let emphasisStyle: EmphasisStyle
  var showsTraffic = false
  var pointOfInterestFilter: MKPointOfInterestFilter?
  init(elevationStyle:ElevationStyle = .flat, emphasisStyle:EmphasisStyle = .default) {
    self.elevationStyle=elevationStyle
    self.emphasisStyle=emphasisStyle
  }
}
class MKMapCamera {
  var centerCoordinate: CLLocationCoordinate2D
  var centerCoordinateDistance: CLLocationDistance
  var pitch, heading: Double
  init(lookingAtCenter center: CLLocationCoordinate2D, fromDistance distance: CLLocationDistance,
       pitch: CGFloat, heading: Double) {
    centerCoordinate=center
    centerCoordinateDistance=distance
    self.pitch=pitch
    self.heading=heading
  }
}

protocol MKMapViewDelegate:AnyObject{
  func mapView(_ mapView:MKMapView,didSelect annotation:any MKAnnotation)
  func mapView(_ mapView:MKMapView,didDeselect annotation:any MKAnnotation)
  func mapView(_ mapView:MKMapView,regionDidChangeAnimated animated:Bool)
}
extension MKMapViewDelegate{
  func mapView(_ mapView:MKMapView,didSelect annotation:any MKAnnotation){}
  func mapView(_ mapView:MKMapView,didDeselect annotation:any MKAnnotation){}
  func mapView(_ mapView:MKMapView,regionDidChangeAnimated animated:Bool){}
}
class MKMapView: UIView {
  weak var delegate:(any MKMapViewDelegate)?
  private(set) var annotations=[any MKAnnotation]()
  private(set) var selectedAnnotations=[any MKAnnotation]()
  func addAnnotation(_ annotation:any MKAnnotation){addAnnotations([annotation])}
  func addAnnotations(_ annotations:[any MKAnnotation]){
    var seen=Set(self.annotations.map(ObjectIdentifier.init))
    for item in annotations where seen.insert(ObjectIdentifier(item)).inserted{self.annotations.append(item)}
  }
  func removeAnnotation(_ annotation:any MKAnnotation){
    deselectAnnotation(annotation,animated:false)
    annotations.removeAll{$0===annotation}
  }
  func removeAnnotations(_ annotations:[any MKAnnotation]){
    let removed=Set(annotations.map(ObjectIdentifier.init))
    for item in selectedAnnotations where removed.contains(ObjectIdentifier(item)){deselectAnnotation(item,animated:false)}
    self.annotations.removeAll{removed.contains(ObjectIdentifier($0))}
  }
  func selectAnnotation(_ annotation:any MKAnnotation,animated:Bool){
    guard annotations.contains(where:{$0===annotation}),!selectedAnnotations.contains(where:{$0===annotation}) else{return}
    if let current=selectedAnnotations.first{deselectAnnotation(current,animated:animated)}
    selectedAnnotations=[annotation]
    delegate?.mapView(self,didSelect:annotation)
  }
  func deselectAnnotation(_ annotation:(any MKAnnotation)?,animated:Bool){
    guard let current=selectedAnnotations.first, annotation==nil || annotation === current else{return}
    selectedAnnotations=[]
    delegate?.mapView(self,didDeselect:current)
  }
  var isZoomEnabled=true, isPitchEnabled=true, isScrollEnabled=true, isRotateEnabled=true
  var showsCompass=true, showsUserLocation=false
  var preferredConfiguration=MKStandardMapConfiguration()
  var camera=MKMapCamera(lookingAtCenter: .init(latitude:0,longitude:0),fromDistance:1000000,pitch:0,heading:0) {
    didSet { fixedSpan=nil }
  }
  private var fixedSpan:MKCoordinateSpan?=MKCoordinateSpan(latitudeDelta:170,longitudeDelta:360)
  var centerCoordinate:CLLocationCoordinate2D {
    get {camera.centerCoordinate}
    set {camera.centerCoordinate=newValue}
  }
  var region:MKCoordinateRegion {
    get {
      if let fixedSpan {return MKCoordinateRegion(center:centerCoordinate,span:fixedSpan)}
      let meters=max(1,camera.centerCoordinateDistance)
      return MKCoordinateRegion(center:centerCoordinate,latitudinalMeters:meters,longitudinalMeters:meters)
    }
    set {
      fixedSpan=newValue.span
      centerCoordinate=newValue.center
      camera.centerCoordinateDistance=newValue.span.latitudeDelta*111320
    }
  }
  func setRegion(_ region: MKCoordinateRegion, animated: Bool) { self.region=region }
  func setCamera(_ camera: MKMapCamera, animated: Bool) { self.camera=camera }
  func setCenter(_ coordinate:CLLocationCoordinate2D, animated:Bool) {centerCoordinate=coordinate}
  override func preview() -> PocketElement {
    var modes: MapInteractionModes=[]
    if isZoomEnabled {modes.insert(.zoom)}
    if isScrollEnabled {modes.insert(.pan)}
    let binding=Binding(get:{self.region},set:{region in
      self.region=region
      self.delegate?.mapView(self,regionDidChangeAnimated:false)
    })
    var map=Map(coordinateRegion:binding,interactionModes:modes)
    map.points=annotations.prefix(1024).map{MapPoint($0.coordinate,$0.title,$0.subtitle)}
    map.select={ [weak self] index,active in
      guard let self,self.annotations.indices.contains(index) else{return}
      let item=self.annotations[index]
      if active{self.selectAnnotation(item,animated:false)}else{self.deselectAnnotation(item,animated:false)}
    }
    return PocketElement(.effect,"mapHost",map)
  }
}
