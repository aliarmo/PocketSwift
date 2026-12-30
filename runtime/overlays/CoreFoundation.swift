#sourceLocation(file:"PocketSwift+CoreFoundation.swift",line:1)
import struct FoundationEssentials.Data

typealias CFData=Data
typealias CFDictionary=[String:Any]
typealias CFString=String
typealias CFTypeRef=AnyObject
typealias CFURL=URL
typealias CFArray=[Any]
typealias CFLocale=Locale
typealias CFIndex=Int
typealias CFOptionFlags=UInt
typealias CFRange=NSRange
func CFRangeMake(_ start:Int,_ length:Int)->CFRange{CFRange(location:start,length:length)}
