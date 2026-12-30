// PocketSwift: calendar-data-only
import Foundation
import SwiftUI

struct ContentView: View {
    private func stamp(_ moment:Date)->String{
      let formatter=DateFormatter()
      formatter.locale=Locale(identifier:"en_US_POSIX")
      formatter.dateFormat="yyyy-MM-dd HH:mm"
      let value=formatter.string(from:moment)
      guard let parsed=formatter.date(from:value),abs(parsed.timeIntervalSince(moment))<60 else{return "bad round trip"}
      formatter.timeZone=TimeZone(secondsFromGMT:0)
      return value+" · "+formatter.string(from:moment)
    }
    // Jan 1, 2025 04:30 UTC. July is used to distinguish DST from a fixed offset.
    @State private var date = Date(timeIntervalSince1970: 1_735_705_800)

    var body: some View {
        VStack {
            Text(TimeZone.current.identifier)
            Text("Day \(Calendar.current.component(.day, from: date))")
            Text("Hour \(Calendar.current.component(.hour, from: date))")
            Text(stamp(date))
            DatePicker("Day", selection: $date, displayedComponents: .date)
        }
    }
}
