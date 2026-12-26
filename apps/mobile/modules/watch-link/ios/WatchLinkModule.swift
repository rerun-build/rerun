import ExpoModulesCore
import UIKit
import WatchConnectivity

// The phone's end of the Apple Watch app (plugins/watch): the crew it shows, sent as the session's
// application context, the latest one winning, and the coworkers' faces as user info, each a PNG. What the watch asks
// for (an answer, a message to the Chief of Staff) comes back to JS, which holds the session.
public class WatchLinkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WatchLink")

    Events("onRequest", "onStateChange")

    OnCreate {
      PhoneWatchLink.shared.activate()
    }

    OnStartObserving("onRequest") { [weak self] in
      PhoneWatchLink.shared.listen { request in
        self?.sendEvent("onRequest", request)
      }
    }

    OnStopObserving("onRequest") {
      PhoneWatchLink.shared.listen(nil)
    }

    OnStartObserving("onStateChange") { [weak self] in
      PhoneWatchLink.shared.onStateChange = { self?.sendEvent("onStateChange", [:]) }
    }

    OnStopObserving("onStateChange") {
      PhoneWatchLink.shared.onStateChange = nil
    }

    Function("isInstalled") {
      PhoneWatchLink.shared.installed
    }

    Function("respond") { (outcome: [String: Any]) in
      PhoneWatchLink.shared.respond(outcome)
    }

    // `faces`: each face the snapshot names, by name, and where the app drew it. An empty `json` clears
    // the watch, once nobody is signed in.
    Function("updateSnapshot") { (json: String, faces: [String: String]) in
      PhoneWatchLink.shared.update(json: json, faces: faces)
    }
  }
}

final class PhoneWatchLink: NSObject, WCSessionDelegate {
  static let shared = PhoneWatchLink()

  private let lock = NSLock()
  private var lastJson: String?
  private var faces: [String: String] = [:]
  private static let sentFacesKey = "watchLink.sentFaces"
  // What the last activated session said, for a launch in the background that asks before its session is up.
  private static let installedKey = "watchLink.installed"
  var onStateChange: (() -> Void)?
  // Requests that came before JS listened: the watch woke the app, which is still starting.
  private var pending: [[String: Any]] = []
  private var listener: (([String: Any]) -> Void)?
  // Each request keeps the app running in the background until its outcome is sent.
  private var backgroundTasks: [String: UIBackgroundTaskIdentifier] = [:]

  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  private var watchAppInstalled: Bool {
    let session = WCSession.default
    return WCSession.isSupported() && session.activationState == .activated && session.isPaired && session.isWatchAppInstalled
  }

  var installed: Bool {
    guard WCSession.isSupported() else { return false }
    if WCSession.default.activationState == .activated { return watchAppInstalled }
    return UserDefaults.standard.bool(forKey: Self.installedKey)
  }

  private func stateChanged() {
    UserDefaults.standard.set(watchAppInstalled, forKey: Self.installedKey)
    onStateChange?()
  }

  func update(json: String, faces: [String: String]) {
    lock.withLock {
      lastJson = json
      self.faces = faces
    }
    send()
  }

  // Sent again once the session is up: the first snapshot of a launch often comes before it.
  private func send() {
    guard watchAppInstalled else { return }
    let (json, faces) = lock.withLock { (lastJson, self.faces) }
    guard let json else { return }
    do {
      try WCSession.default.updateApplicationContext(["snapshot": json])
    } catch {
      NSLog("[watch] the crew was not sent: \(error.localizedDescription)")
    }
    transferFaces(Array(faces.keys))
  }

  // A face goes once: the watch keeps it, and asks for it again if it lost it (`faces`). One that did not
  // go is sent again with the next crew.
  private func transferFaces(_ names: [String]) {
    var sent = Set(UserDefaults.standard.stringArray(forKey: Self.sentFacesKey) ?? [])
    let paths = lock.withLock { faces }
    for name in names where !sent.contains(name) {
      guard let path = paths[name], let png = FileManager.default.contents(atPath: path) else { continue }
      deliver(["kind": "face", "name": name, "png": png])
      sent.insert(name)
    }
    UserDefaults.standard.set(Array(sent), forKey: Self.sentFacesKey)
  }

  private func forgetSentFaces(_ names: [String]? = nil) {
    guard let names else { return UserDefaults.standard.removeObject(forKey: Self.sentFacesKey) }
    let sent = Set(UserDefaults.standard.stringArray(forKey: Self.sentFacesKey) ?? []).subtracting(names)
    UserDefaults.standard.set(Array(sent), forKey: Self.sentFacesKey)
  }

  private func receive(_ payload: [String: Any]) {
    if payload["kind"] as? String == "faces", let names = payload["names"] as? [String] {
      forgetSentFaces(names)
      return transferFaces(names)
    }
    guard let id = payload["id"] as? String else { return }
    DispatchQueue.main.async {
      self.holdInBackground(id)
      if let listener = self.listener { listener(payload) } else { self.pending.append(payload) }
    }
  }

  func listen(_ listener: (([String: Any]) -> Void)?) {
    DispatchQueue.main.async {
      self.listener = listener
      guard let listener else { return }
      let waiting = self.pending
      self.pending = []
      waiting.forEach(listener)
    }
  }

  func respond(_ reply: [String: Any]) {
    // The session carries property-list values only: a null of JS would sink the whole outcome.
    let outcome = reply.filter { !($0.value is NSNull) }
    if WCSession.default.activationState == .activated { deliver(outcome) }
    if let id = outcome["id"] as? String { DispatchQueue.main.async { self.release(id) } }
  }

  // At once when the watch app is in reach, queued for it otherwise: a queued transfer can wait minutes.
  private func deliver(_ payload: [String: Any]) {
    let session = WCSession.default
    if session.isReachable {
      session.sendMessage(payload, replyHandler: nil) { _ in session.transferUserInfo(payload) }
    } else {
      session.transferUserInfo(payload)
    }
  }

  private func holdInBackground(_ id: String) {
    guard backgroundTasks[id] == nil else { return }
    backgroundTasks[id] = UIApplication.shared.beginBackgroundTask(withName: "watch-request") { [weak self] in self?.release(id) }
  }

  private func release(_ id: String) {
    guard let task = backgroundTasks.removeValue(forKey: id) else { return }
    UIApplication.shared.endBackgroundTask(task)
  }

  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    guard activationState == .activated else { return }
    stateChanged()
    send()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  // The watch app was installed again, or another watch paired: it has none of the faces.
  func sessionWatchStateDidChange(_ session: WCSession) {
    if !session.isWatchAppInstalled { forgetSentFaces() }
    stateChanged()
    send()
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    receive(message)
  }

  func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
    receive(userInfo)
  }

  func session(_ session: WCSession, didFinish userInfoTransfer: WCSessionUserInfoTransfer, error: Error?) {
    guard let error, userInfoTransfer.userInfo["kind"] as? String == "face", let name = userInfoTransfer.userInfo["name"] as? String else { return }
    NSLog("[watch] a face was not sent: \(error.localizedDescription)")
    forgetSentFaces([name])
  }
}
