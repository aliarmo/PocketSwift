// Simulator fixture. Copy a trusted build to the application's temporary
// directory, then exercise the same file:// player a recipient opens.
import SwiftUI
import WebKit

@main
struct EmbeddedPreview: App {
    var body: some Scene {
        WindowGroup { LocalPreview().ignoresSafeArea() }
    }
}

struct LocalPreview: UIViewRepresentable {
    final class Probe: NSObject, WKScriptMessageHandler {
        let url = URL(string: "__LOCAL_URL__")!

        func send(_ result: String) {
            var request = URLRequest(url: url)
            request.httpMethod = "POST"
            request.httpBody = Data(result.utf8)
            URLSession.shared.dataTask(with: request).resume()
        }

        func userContentController(_ userContentController: WKUserContentController,
                                   didReceive message: WKScriptMessage) {
            if message.frameInfo.isMainFrame, let value = message.body as? String {
                send(value)
            }
        }
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        let probe = Probe()
        let script = #"""
        __PROBE__
        """#
        config.userContentController.add(probe, name: "probe")
        config.userContentController.addUserScript(
            WKUserScript(source: script, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let web = WKWebView(frame: .zero, configuration: config)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        Task { @MainActor in
            do {
                let (data, _) = try await URLSession.shared.data(from: probe.url)
                let file = FileManager.default.temporaryDirectory.appendingPathComponent("play.html")
                try data.write(to: file, options: .atomic)
                web.loadFileURL(file, allowingReadAccessTo: file)
            } catch {
                probe.send(#"{"error":"Could not copy player to the simulator"}"#)
            }
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
