#sourceLocation(file:"PocketSwift+Vision.swift",line:1)
// Do not claim that a photo has no text. The in-browser worker has no
// recognition service and never uploads an image to an external service.
enum VNError:LocalizedError {
  case unsupportedRequest,imageUnavailable
  var errorDescription:String?{
    switch self {
    case .unsupportedRequest:return "Text recognition is unavailable in a browser preview."
    case .imageUnavailable:return "Barcode recognition requires a locally decodable image and a browser with WebAssembly stack switching."
    }
  }
}
enum VNRequestTextRecognitionLevel {case accurate,fast}
class VNRequest{}
typealias VNConfidence=Float
struct VNRecognizedText{let string:String;let confidence:VNConfidence}
struct VNRecognizedTextObservation{
  let boundingBox:SwiftUI.CGRect
  private let candidates:[VNRecognizedText]
  func topCandidates(_ count:Int)->[VNRecognizedText]{Array(candidates.prefix(max(0,count)))}
}
final class VNRecognizeTextRequest:VNRequest{
  var recognitionLevel:VNRequestTextRecognitionLevel = .accurate
  var usesLanguageCorrection=true
  var recognitionLanguages:[String]=[]
  var results:[VNRecognizedTextObservation]?{nil}
}
struct VNImageOption:Hashable{}
enum VNBarcodeSymbology:Int,CaseIterable,Sendable { case ean13=1,ean8=2,upce=4 }
struct VNBarcodeObservation:Sendable {
  let payloadStringValue:String?
  let symbology:VNBarcodeSymbology
}
final class VNDetectBarcodesRequest:VNRequest {
  var symbologies=VNBarcodeSymbology.allCases
  fileprivate(set) var results:[VNBarcodeObservation]?
}
@_extern(wasm,module:"pocket_photo",name:"barcode")
private func readBarcode(_ id:Int32,_ data:UnsafeRawPointer?,_ length:Int32,
                         _ formats:Int32,_ result:UnsafeMutablePointer<UInt8>?)->Int32
final class VNImageRequestHandler{
  private let image:CGImage
  init(cgImage:CGImage,options:[VNImageOption:Any]=[:]){image=cgImage}
  func perform(_ requests:[VNRequest]) throws{
    for request in requests {
      guard let scan=request as? VNDetectBarcodesRequest else{throw VNError.unsupportedRequest}
      scan.results=nil
      guard let bitmap=image.bitmap else{throw VNError.imageUnavailable}
      let options=scan.symbologies.reduce(Int32(0)){$0 | Int32($1.rawValue)}
      var digits=Array(repeating:UInt8(0),count:13)
      let kind=digits.withUnsafeMutableBufferPointer { result in
        if let data=bitmap.imageSource {
          return data.withUnsafeBytes { bytes in
            readBarcode(Int32(bitmap.token),bytes.baseAddress,Int32(bytes.count),options,result.baseAddress)
          }
        }
        return readBarcode(Int32(bitmap.token),nil,0,options,result.baseAddress)
      }
      if kind==0{scan.results=[];continue}
      guard let code=VNBarcodeSymbology(rawValue:Int(kind)) else{throw VNError.imageUnavailable}
      let value=String(decoding:digits.prefix(code == .ean13 ? 13:8),as:UTF8.self)
      scan.results=[VNBarcodeObservation(payloadStringValue:value,symbology:code)]
    }
  }
}
protocol VNDocumentCameraViewControllerDelegate:AnyObject{}
final class VNDocumentCameraViewController:UIViewController{
  static var isSupported:Bool{false}
  weak var delegate:(any VNDocumentCameraViewControllerDelegate)?
}
final class VNDocumentCameraScan {
  private let pages:[UIImage]
  private init(pages:[UIImage]){self.pages=pages}
  var pageCount:Int{pages.count}
  func imageOfPage(at index:Int)->UIImage{pages[index]}
}
