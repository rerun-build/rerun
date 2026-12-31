import CarPlay
import UIKit

// What the car shows, kept for as long as it stays connected. JavaScript describes the whole stack each
// time; this keeps every template whose key and make stay, updates it in place, and only pushes or pops
// the rest, so the car does not redraw a screen the person is looking at.
@MainActor
final class CarScene: NSObject, CPInterfaceControllerDelegate {
  static let shared = CarScene()

  private nonisolated static let connection = NSLock()
  nonisolated(unsafe) private static var connectedNow = false

  // Read from the JavaScript thread: a car that connected before the module was there is not missed.
  nonisolated static var isConnected: Bool {
    connection.lock()
    defer { connection.unlock() }
    return connectedNow
  }

  private static func setConnected(_ value: Bool) {
    connection.lock()
    connectedNow = value
    connection.unlock()
  }

  private final class Shown {
    let key: String
    let template: CPTemplate
    let make: String
    var content: String

    init(key: String, template: CPTemplate, make: String, content: String) {
      self.key = key
      self.template = template
      self.make = make
      self.content = content
    }
  }

  weak var module: CarPlayModule?
  private var interface: CPInterfaceController?
  private var shown: [Shown] = []
  private var wanted: [CarEntryRecord] = []
  private var states: [CarStateRecord] = []
  private var faces: [String: UIImage] = [:]
  private var alertTitle: String?

  func connect(_ interfaceController: CPInterfaceController) {
    interface = interfaceController
    interfaceController.delegate = self
    shown = []
    alertTitle = nil
    interfaceController.setRootTemplate(CPListTemplate(title: nil, sections: []), animated: false, completion: nil)
    Self.setConnected(true)
    module?.sendEvent("connected")
    if !wanted.isEmpty { apply() }
  }

  func disconnect() {
    interface = nil
    shown = []
    wanted = []
    faces = [:]
    alertTitle = nil
    Self.setConnected(false)
    module?.sendEvent("disconnected")
  }

  func leftTheFront() {
    module?.sendEvent("background")
  }

  func setStack(_ entries: [CarEntryRecord], states: [CarStateRecord]) {
    wanted = entries
    self.states = states
    apply()
  }

  func setFace(_ image: UIImage, for agentId: String) {
    faces[agentId] = image
    apply()
  }

  func showAlert(_ alert: CarScreenRecord?) {
    guard let interface else { return }
    let title = alert?.title
    if title == alertTitle { return }
    alertTitle = title
    let present = { [weak self] in
      guard let self, let alert, let title, self.alertTitle == title else { return }
      let action = CPAlertAction(title: alert.action ?? "OK", style: .default) { [weak self] _ in
        self?.alertDoneByPerson()
      }
      interface.presentTemplate(CPAlertTemplate(titleVariants: [title], actions: [action]), animated: true, completion: nil)
    }
    if interface.presentedTemplate != nil {
      interface.dismissTemplate(animated: true) { _, _ in present() }
    } else {
      present()
    }
  }

  private func alertDoneByPerson() {
    alertTitle = nil
    interface?.dismissTemplate(animated: true, completion: nil)
    module?.sendEvent("alertDone")
  }

  private func apply() {
    guard let interface else { return }
    var kept = 0
    while kept < min(shown.count, wanted.count), shown[kept].key == wanted[kept].key, shown[kept].make == make(of: wanted[kept].screen) {
      update(shown[kept], to: wanted[kept].screen)
      kept += 1
    }
    if kept == shown.count && kept == wanted.count { return }

    let fresh = wanted[kept...].map(build)
    let popped = shown.count > kept
    shown = Array(shown[..<kept]) + fresh

    if kept == 0 {
      let root = fresh.first?.template ?? CPListTemplate(title: nil, sections: [])
      interface.setRootTemplate(root, animated: false) { [weak self] _, _ in
        self?.push(Array(fresh.dropFirst()))
      }
    } else if popped {
      interface.pop(to: shown[kept - 1].template, animated: fresh.isEmpty) { [weak self] _, _ in
        self?.push(fresh)
      }
    } else {
      push(fresh)
    }
  }

  private func push(_ templates: [Shown]) {
    guard let interface, let first = templates.first else { return }
    interface.pushTemplate(first.template, animated: templates.count == 1) { [weak self] _, _ in
      self?.push(Array(templates.dropFirst()))
    }
  }

  // MARK: Templates

  // What cannot change in place: a voice template takes its states and their picture once.
  private func make(of screen: CarScreenRecord) -> String {
    switch screen.kind {
    case "voice":
      let id = screen.coworker?.id ?? ""
      let titles = states.map { $0.title }.joined(separator: "|")
      return "voice:\(id):\(faces[id] != nil):\(titles)"
    default:
      return screen.kind
    }
  }

  private func content(of screen: CarScreenRecord) -> String {
    switch screen.kind {
    case "voice":
      let buttons = screen.trailing.map { $0.id }.joined(separator: ",")
      return "\(screen.state?.id ?? ""):\(buttons)"
    default:
      let items = screen.sections.map { section in
        "\(section.header ?? ""):" + section.items.map { "\($0.id)=\($0.name):\($0.detail ?? ""):\(faces[$0.id] != nil)" }.joined(separator: ",")
      }
      return "\(screen.title ?? "")|" + items.joined(separator: "|")
    }
  }

  private func build(_ entry: CarEntryRecord) -> Shown {
    let screen = entry.screen
    let template: CPTemplate
    if screen.kind == "voice" {
      let face = faces[screen.coworker?.id ?? ""]
      let voice = CPVoiceControlTemplate(voiceControlStates: states.map {
        CPVoiceControlState(identifier: $0.id, titleVariants: [$0.title], image: face, repeats: $0.repeats)
      })
      setButtons(of: voice, from: screen)
      if let state = screen.state?.id { voice.activateVoiceControlState(withIdentifier: state) }
      template = voice
    } else {
      template = CPListTemplate(title: screen.title, sections: sections(of: screen))
    }
    return Shown(key: entry.key, template: template, make: make(of: screen), content: content(of: screen))
  }

  private func update(_ shown: Shown, to screen: CarScreenRecord) {
    let content = content(of: screen)
    if content == shown.content { return }
    shown.content = content
    if let voice = shown.template as? CPVoiceControlTemplate {
      setButtons(of: voice, from: screen)
      if let state = screen.state?.id, voice.activeStateIdentifier != state {
        voice.activateVoiceControlState(withIdentifier: state)
      }
    } else if let list = shown.template as? CPListTemplate {
      list.updateSections(sections(of: screen))
    }
  }

  // The call's bar: the microphone and hanging up, on the right. CarPlay draws them from iOS 26.4, the
  // first to have this kind of app. Left unset, the left side gets a cross of CarPlay's own, which breaks
  // the call screen.
  private func setButtons(of voice: CPVoiceControlTemplate, from screen: CarScreenRecord) {
    if #available(iOS 26.4, *) {
      voice.leadingNavigationBarButtons = []
      voice.trailingNavigationBarButtons = screen.trailing.map(barButton)
    }
  }

  private func barButton(_ button: CarButtonRecord) -> CPBarButton {
    let id = button.id
    return CPBarButton(image: UIImage(systemName: button.symbol) ?? UIImage()) { [weak self] _ in
      self?.module?.sendEvent("button", ["id": id])
    }
  }

  // A row's symbol in a disc of its own: CarPlay never tints a row's picture, and draws a bare symbol black
  // on its dark list.
  private func badge(_ symbol: String) -> UIImage? {
    let size = CPListItem.maximumImageSize
    let weight = UIImage.SymbolConfiguration(pointSize: size.height * 0.45, weight: .medium)
    guard let glyph = UIImage(systemName: symbol, withConfiguration: weight)?.withTintColor(.white, renderingMode: .alwaysOriginal) else { return nil }
    return UIGraphicsImageRenderer(size: size).image { _ in
      UIColor.systemGray.setFill()
      UIBezierPath(ovalIn: CGRect(origin: .zero, size: size)).fill()
      glyph.draw(at: CGPoint(x: (size.width - glyph.size.width) / 2, y: (size.height - glyph.size.height) / 2))
    }
  }

  private func sections(of screen: CarScreenRecord) -> [CPListSection] {
    screen.sections.map { section in
      let items = section.items.map { row -> CPListItem in
        let image = row.symbol.flatMap(badge) ?? faces[row.id]
        let item = CPListItem(text: row.name, detailText: row.detail, image: image, accessoryImage: nil, accessoryType: row.opens ? .disclosureIndicator : .none)
        let id = row.id
        item.handler = { [weak self] _, completion in
          self?.module?.sendEvent("pick", ["id": id])
          completion()
        }
        return item
      }
      return CPListSection(items: items, header: section.header, sectionIndexTitle: nil)
    }
  }

  // MARK: CPInterfaceControllerDelegate

  // A template that leaves while it is still meant to be there, and is gone from CarPlay's stack: the
  // person went back with the car's own button.
  func templateDidDisappear(_ aTemplate: CPTemplate, animated: Bool) {
    guard let interface,
      let depth = shown.firstIndex(where: { $0.template === aTemplate }),
      !interface.templates.contains(where: { $0 === aTemplate })
    else { return }
    shown = Array(shown[..<depth])
    wanted = Array(wanted.prefix(depth))
    module?.sendEvent("popped", ["depth": depth])
  }
}
