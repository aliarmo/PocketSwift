import Combine
import CoreLocation

final class Position: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var label = "Location not attached"
    private let manager = CLLocationManager()
    private var pending = false

    func locate() {
        pending = true
        label = "Locating…"
        manager.delegate = self
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
        } else {
            requestFix()
        }
    }

    private func requestFix() {
        guard pending else { return }
        if manager.authorizationStatus == .denied || manager.authorizationStatus == .restricted {
            label = "Location denied"
            pending = false
        } else if manager.authorizationStatus != .notDetermined {
            manager.requestLocation()
        }
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) { requestFix() }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let position = locations.last?.coordinate else { return }
        pending = false
        label = "\(position.latitude), \(position.longitude)"
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        pending = false
        label = manager.authorizationStatus == .denied ? "Location denied" : "Location unavailable"
    }
}
