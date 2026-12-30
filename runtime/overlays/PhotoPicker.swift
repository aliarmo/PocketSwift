#sourceLocation(file:"PocketSwift+PhotoPicker.swift",line:1)
enum PHPickerFilter{case images}
struct PHPickerConfiguration{
  var filter:PHPickerFilter?
  var selectionLimit=1
}
struct PHPickerResult{
  let itemProvider:NSItemProvider
  let assetIdentifier:String?=nil
}
@MainActor @preconcurrency protocol PHPickerViewControllerDelegate:AnyObject{
  func picker(_ picker:PHPickerViewController,didFinishPicking results:[PHPickerResult])
}
final class PHPickerViewController:UIViewController{
  let configuration:PHPickerConfiguration
  weak var delegate:(any PHPickerViewControllerDelegate)?
  init(configuration:PHPickerConfiguration){
    self.configuration=configuration
    super.init()
  }
  override func preview()->PocketElement{
    PocketElement(.photoPicker,"library"){[weak self] e in
      guard let self else{return}
      let results=e.x>0 ? [PHPickerResult(itemProvider:NSItemProvider(object:UIImage(e)))]:[]
      self.delegate?.picker(self,didFinishPicking:results)
    }
  }
}
