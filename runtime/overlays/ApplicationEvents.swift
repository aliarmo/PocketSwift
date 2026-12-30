#sourceLocation(file:"PocketSwift+ApplicationEvents.swift",line:1)
extension UIApplication {
  static let keyboardWillShowNotification=Notification.Name("UIKeyboardWillShowNotification")
  static let keyboardWillHideNotification=Notification.Name("UIKeyboardWillHideNotification")
  static let keyboardDidShowNotification=Notification.Name("UIKeyboardDidShowNotification")
  static let keyboardDidHideNotification=Notification.Name("UIKeyboardDidHideNotification")
  static let willTerminateNotification = Notification.Name("UIApplicationWillTerminateNotification")
  static let willEnterForegroundNotification = Notification.Name("UIApplicationWillEnterForegroundNotification")
  static let didBecomeActiveNotification = Notification.Name("UIApplicationDidBecomeActiveNotification")
  static let willResignActiveNotification = Notification.Name("UIApplicationWillResignActiveNotification")
  static let didEnterBackgroundNotification = Notification.Name("UIApplicationDidEnterBackgroundNotification")
}
