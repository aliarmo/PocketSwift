// A worker owns one Swift instance. Keeping the slots here avoids host calls
// in drawing loops, and ordinary apps need no additional WebAssembly imports.
private var slots = [Double](repeating: 0, count: 24)

@_cdecl("tune") public func tune(_ slot: Int32, _ number: Double) {
  guard slots.indices.contains(Int(slot)), number.isFinite, abs(number) <= 1_000_000 else { return }
  slots[Int(slot)] = number
}

enum PocketTuning {
  static func whole(_ slot: Int) -> Int { Int(slots[slot]) }
  static func real(_ slot: Int) -> Double { slots[slot] }
}
