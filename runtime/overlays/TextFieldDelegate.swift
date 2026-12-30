// NSRange brings in Foundation's full locale database on WASI. Only
// modules implementing this UIKit callback need the range conversion.
protocol UITextFieldDelegate:SwiftUI.UITextFieldDelegate {
  func textField(_ textField:UITextField,shouldChangeCharactersIn range:NSRange,replacementString string:String)->Bool
}
extension UITextFieldDelegate {
  func textField(_ textField:UITextField,shouldChangeCharactersIn range:NSRange,replacementString string:String)->Bool{true}
  func _pocketEdit(_ field:UITextField,location:Int,length:Int,replacement:String)->Bool{
    textField(field,shouldChangeCharactersIn:NSRange(location:location,length:length),replacementString:replacement)
  }
}
