import Combine
import Dispatch
import Foundation
import SwiftUI

@main
struct Timers: App {
    var body: some Scene { WindowGroup { ClockView() } }
}

struct ClockView: View {
    @State private var seconds = 0
    @State private var count = 0
    @State private var delayed = false
    @State private var subscribed = false
    @State private var bad = false

    var body: some View {
        VStack {
            Text("Fired · \(seconds)")
            Text("Received · \(count)")
            Text(delayed ? "Finished" : "Waiting")
            Text(bad ? "Unexpected callback" : "Cancelled")
            Button("Start") {
                let cancelled = DispatchWorkItem { bad = true }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.01, execute: cancelled)
                cancelled.cancel()
                Timer.scheduledTimer(withTimeInterval: 0.04, repeats: true) { timer in
                    seconds += 1
                    if seconds == 3 { timer.invalidate() }
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(50)) {
                    delayed = true
                }
            }
            Button(subscribed ? "Unsubscribe" : "Subscribe") { subscribed.toggle() }
            if subscribed {
                Text("Connected")
                    .onReceive(Timer.publish(every: 0.05, on: .main, in: .common).autoconnect()) { _ in
                        count += 1
                    }
            }
        }
    }
}
