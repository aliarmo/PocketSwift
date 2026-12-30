#sourceLocation(file:"PocketSwift+Autorelease.swift",line:1)
// Swift/WASI uses ARC and has no Objective-C autorelease queues.
func autoreleasepool<Result>(invoking body:() throws->Result) rethrows->Result {
  try body()
}
#sourceLocation()
