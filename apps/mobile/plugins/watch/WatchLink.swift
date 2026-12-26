import WatchConnectivity

// The watch's end of the phone's WatchLink (modules/watch-link): the crew comes as the session's
// application context, the faces as user info.
final class WatchLink: NSObject, WCSessionDelegate {
    static let shared = WatchLink()

    private let lock = NSLock()
    // Asked before the session was up: a notification's button launches the app, which answers at once.
    private var waiting: [[String: Any]] = []

    func activate() {
        guard WCSession.isSupported() else { return }
        WCSession.default.delegate = self
        WCSession.default.activate()
    }

    private func apply(_ context: [String: Any]) {
        guard let json = context["snapshot"] as? String else { return }
        Task { @MainActor in
            WatchStore.shared.apply(Data(json.utf8))
            askForMissingFaces()
        }
    }

    @MainActor
    private func askForMissingFaces() {
        let names = WatchStore.shared.facesToAskFor()
        guard !names.isEmpty else { return }
        send(["kind": "faces", "names": names])
    }

    func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        guard activationState == .activated else { return }
        apply(session.receivedApplicationContext)
        let queued = lock.withLock {
            defer { waiting = [] }
            return waiting
        }
        queued.forEach(send)
    }

    func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        apply(applicationContext)
    }

    // In reach, the message wakes the phone's app at once; otherwise it is queued for the next time.
    func send(_ request: [String: Any]) {
        let session = WCSession.default
        let queued = lock.withLock {
            guard session.activationState != .activated else { return false }
            waiting.append(request)
            return true
        }
        if queued { return }
        if session.isReachable {
            session.sendMessage(request, replyHandler: nil) { _ in session.transferUserInfo(request) }
        } else {
            session.transferUserInfo(request)
        }
    }

    private func receive(_ payload: [String: Any]) {
        if payload["kind"] as? String == "face", let name = payload["name"] as? String, let png = payload["png"] as? Data {
            WatchFiles.saveFace(png, named: name)
            Task { @MainActor in WatchStore.shared.faceArrived() }
        } else if let outcome = WatchChiefOutcome(payload) {
            Task { @MainActor in WatchStore.shared.receive(outcome) }
        } else if let outcome = WatchOutcome(payload) {
            Task { @MainActor in WatchStore.shared.receive(outcome) }
        }
    }

    func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        receive(message)
    }

    func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        receive(userInfo)
    }
}
