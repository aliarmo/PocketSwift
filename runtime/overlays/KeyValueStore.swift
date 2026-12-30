#sourceLocation(file:"PocketSwift+KeyValueStore.swift",line:1)
// Local-only storage for iCloud KVS clients. Preserve the supported property
// list types across a preview restart, but never contact an account, the host
// defaults or an external sync service. No external changes are manufactured.
let NSUbiquitousKeyValueStoreChangeReasonKey = "NSUbiquitousKeyValueStoreChangeReasonKey"
let NSUbiquitousKeyValueStoreChangedKeysKey = "NSUbiquitousKeyValueStoreChangedKeysKey"
let NSUbiquitousKeyValueStoreServerChange = 0
let NSUbiquitousKeyValueStoreInitialSyncChange = 1
let NSUbiquitousKeyValueStoreQuotaViolationChange = 2
let NSUbiquitousKeyValueStoreAccountChange = 3
final class NSUbiquitousKeyValueStore {
  static let `default` = NSUbiquitousKeyValueStore()
  static let didChangeExternallyNotification = Notification.Name("NSUbiquitousKeyValueStoreDidChangeExternallyNotification")
  private let defaults = SwiftUI.UserDefaults(suiteName: "PocketSwift.Preview.KVS")!
  @discardableResult func synchronize() -> Bool { true }
  func object(forKey key: String) -> Any? {
    guard let bytes = defaults.data(forKey: key),
      let values = try? PropertyListSerialization.propertyList(from: bytes, format: nil) as? [Any]
    else { return nil }
    return values.first
  }
  func set(_ object: Any?, forKey key: String) {
    guard let value = object else { removeObject(forKey: key); return }
    guard PropertyListSerialization.propertyList([value], isValidFor: .binary),
      let bytes = try? PropertyListSerialization.data(fromPropertyList: [value], format: .binary, options: 0)
    else { return }
    defaults.set(bytes, forKey: key)
  }
  func removeObject(forKey key: String) { defaults.removeObject(forKey: key) }
  func string(forKey key: String) -> String? { object(forKey:key) as? String }
  func data(forKey key: String) -> Data? { object(forKey:key) as? Data }
  func array(forKey key: String) -> [Any]? { object(forKey:key) as? [Any] }
  func dictionary(forKey key: String) -> [String:Any]? { object(forKey:key) as? [String:Any] }
  func longLong(forKey key: String) -> Int64 { (object(forKey:key) as? NSNumber)?.int64Value ?? 0 }
  func double(forKey key: String) -> Double { (object(forKey:key) as? NSNumber)?.doubleValue ?? 0 }
  func bool(forKey key: String) -> Bool { (object(forKey:key) as? NSNumber)?.boolValue ?? false }
}
