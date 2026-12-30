private var library = [String: String]()
func installEffects(_ effects: [String: String]) { library = effects }

@dynamicMemberLookup
struct ShaderLibrary {
  static subscript(dynamicMember name: String) -> ShaderFunction { ShaderFunction(name: name) }
}
struct ShaderFunction {
  let name: String
  func callAsFunction(_ arguments: Shader.Argument...) -> Shader {
    Shader(function: self, arguments: arguments)
  }
}
struct Shader {
  struct Argument {
    var components: [Float]
    var texture:String?
    static func image(_ image:Image)->Self{
      Self(components:[],texture:image.named ?? "")
    }
    var record:String{
      if let texture{
        let hex=texture.utf8.map{byte in (byte<16 ? "0":"")+String(byte,radix:16)}.joined()
        return "@"+hex
      }
      return components.isEmpty ? "bounds":components.map{String($0)}.joined(separator:" ")
    }
    static var boundingRect:Self {Self(components:[])}
    static func color(_ color:Color)->Self{
      let rgb=UIColor(color)
      return .float4(Float(rgb.red*rgb.alpha),Float(rgb.green*rgb.alpha),Float(rgb.blue*rgb.alpha),Float(rgb.alpha))
    }
    static func float<T: BinaryFloatingPoint>(_ n: T) -> Self { Self(components: [Float(n)]) }
    static func float(_ n: Float) -> Self { Self(components: [n]) }
    static func float2(_ x: Float, _ y: Float) -> Self { Self(components: [x, y]) }
    static func float2(_ p: CGPoint) -> Self { .float2(Float(p.x), Float(p.y)) }
    static func float2(_ s: CGSize) -> Self { .float2(Float(s.width), Float(s.height)) }
    static func float3(_ x: Float, _ y: Float, _ z: Float) -> Self { Self(components: [x, y, z]) }
    static func float4(_ x: Float, _ y: Float, _ z: Float, _ w: Float) -> Self {
      Self(components: [x, y, z, w])
    }
  }
  let function: ShaderFunction
  let arguments: [Argument]
}
extension View {
  func colorEffect(_ shader: Shader, isEnabled: Bool = true) -> PocketElement {
    let name = shader.function.name
    let function = library[name] ?? "!Missing or unsupported stitchable function"
    let arguments = shader.arguments.map(\.record).joined(separator:",")
    return PocketElement(.shader, isEnabled ? name + "\0" + arguments + "\0" + function : "", self)
  }
  func layerEffect(_ shader:Shader,maxSampleOffset:CGSize,isEnabled:Bool=true)->PocketElement{
    colorEffect(shader,isEnabled:isEnabled)
  }
  func distortionEffect(_ shader:Shader,maxSampleOffset:CGSize,isEnabled:Bool=true)->PocketElement{
    colorEffect(shader,isEnabled:isEnabled)
  }
}
