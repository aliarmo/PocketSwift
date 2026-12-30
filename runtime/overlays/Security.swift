#sourceLocation(file:"PocketSwift+Security.swift",line:1)
// The browser has no system keychain. Always fail closed, including writes
// and deletes. Never mirror keychain contents into local storage or JS.
typealias OSStatus = Int32
let errSecSuccess:OSStatus = 0
let errSecNotAvailable:OSStatus = -25291
let errSecItemNotFound:OSStatus = -25300
let errSecDuplicateItem:OSStatus = -25299
let kSecClass="class", kSecClassGenericPassword="genp", kSecClassInternetPassword="inet"
let kSecAttrAccount="acct", kSecAttrService="svce", kSecAttrAccessGroup="agrp"
let kSecValueData="v_Data", kSecReturnData="r_Data", kSecReturnAttributes="r_Attributes"
let kSecMatchLimit="m_Limit", kSecMatchLimitOne="m_LimitOne", kSecMatchLimitAll="m_LimitAll"
let kSecAttrAccessible="pdmn", kSecAttrSynchronizable="sync"
let kSecAttrAccessibleWhenUnlocked="ak", kSecAttrAccessibleAfterFirstUnlock="ck"
let kSecAttrAccessibleWhenUnlockedThisDeviceOnly="aku"
let kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly="cku"
@discardableResult func SecItemAdd(_ attributes:CFDictionary,_ result:UnsafeMutablePointer<CFTypeRef?>?)->OSStatus{
  result?.pointee=nil
  return errSecNotAvailable
}
@discardableResult func SecItemCopyMatching(_ query:CFDictionary,_ result:UnsafeMutablePointer<CFTypeRef?>?)->OSStatus{
  result?.pointee=nil
  return errSecNotAvailable
}
@discardableResult func SecItemUpdate(_ query:CFDictionary,_ changes:CFDictionary)->OSStatus{errSecNotAvailable}
@discardableResult func SecItemDelete(_ query:CFDictionary)->OSStatus{errSecNotAvailable}
