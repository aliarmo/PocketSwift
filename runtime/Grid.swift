func Grid(alignment: Alignment = .center, horizontalSpacing: CGFloat? = nil,
          verticalSpacing: CGFloat? = nil, @ViewBuilder content: () -> Group) -> PocketElement {
  PocketElement(.effect,"matrix \(horizontalSpacing ?? 8) \(verticalSpacing ?? 8) \(alignment.rawValue)",content())
}
func GridRow(alignment: VerticalAlignment? = nil, @ViewBuilder content: () -> Group) -> PocketElement {
  PocketElement(.effect,"matrixRow \(alignment?.rawValue ?? "center")",content())
}
extension View {
  func gridColumnAlignment(_ alignment:HorizontalAlignment)->PocketElement {
    PocketElement(.effect,"cellColumn "+alignment.rawValue,self)
  }
  func gridCellAnchor(_ anchor:UnitPoint) -> PocketElement {
    PocketElement(.effect,"cellAnchor \(anchor.x) \(anchor.y)",self)
  }
  func gridCellColumns(_ count:Int) -> PocketElement {
    PocketElement(.effect,"cellSpan \(max(1,min(128,count)))",self)
  }
  func gridCellUnsizedAxes(_ axes:Axis.Set) -> PocketElement {
    PocketElement(.effect,"cellAxis \(axes.rawValue)",self)
  }
}

enum GaugeStyle {
  case automatic,linearCapacity,accessoryLinearCapacity,accessoryLinear,accessoryCircularCapacity,accessoryCircular
}
extension EnvironmentValues {
  private enum GaugeStyleKey:EnvironmentKey {static let defaultValue=GaugeStyle.automatic}
  var gaugeStyle:GaugeStyle{get{self[GaugeStyleKey.self]}set{self[GaugeStyleKey.self]=newValue}}
}
extension View {
  func gaugeStyle(_ value:GaugeStyle)->some View{environment(\.gaugeStyle,value)}
}
struct Gauge: View {
  @Environment(\.gaugeStyle) private var inherited
  private var style:GaugeStyle = .automatic
  private var ink:AnyShapeStyle?
  func gaugeStyle(_ value:GaugeStyle)->Gauge { var g=self;g.style=value;return g }
  func tint(_ style:AnyShapeStyle)->Gauge { var g=self;g.ink=style;return g }
  let amount: Double
  let label: Group
  let current: Group
  let minimum: Group
  let maximum: Group
  init<V: BinaryFloatingPoint>(value: V, in bounds: ClosedRange<V> = 0...1, @ViewBuilder label: () -> Group,
    @ViewBuilder currentValueLabel: () -> Group = { Group([]) },
    @ViewBuilder minimumValueLabel: () -> Group = { Group([]) },
    @ViewBuilder maximumValueLabel: () -> Group = { Group([]) }) {
    let span=bounds.upperBound-bounds.lowerBound
    let fraction = span > 0 ? Double((value-bounds.lowerBound)/span) : 0
    self.amount = fraction.isFinite ? min(1,max(0,fraction)) : 0
    self.label=label()
    self.current=currentValueLabel()
    self.minimum=minimumValueLabel()
    self.maximum=maximumValueLabel()
  }
  var body: some View {
    let applied=style == .automatic ? inherited:style
    if applied == .accessoryCircularCapacity || applied == .accessoryCircular {
      let stroke = StrokeStyle(lineWidth:4,lineCap:.round)
      let arc = Circle().trim(from:0,to:amount)
      ZStack {
        Circle().stroke(Color.secondary.opacity(0.22),style:stroke)
        if let gradient=ink?.linear {
          arc.stroke(gradient,style:stroke).rotationEffect(.degrees(-90))
        } else {
          arc.stroke(ink?.baseColor ?? .tint,style:stroke).rotationEffect(.degrees(-90))
        }
        if current.children.isEmpty {label.padding(12)} else {current}
      }
      .frame(width:40,height:40)
    } else {
      linear
    }
  }
  private var linear:some View {
    VStack(spacing:3) {
      if !label.children.isEmpty || !current.children.isEmpty {
        HStack { label; Spacer(); current }
      }
      HStack {
        minimum
        ProgressView(value:amount)
        maximum
      }
    }
  }
}
