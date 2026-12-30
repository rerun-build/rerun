// The hands of a coworker on one window of this Mac, for the desktop app's main process. It speaks
// JSON lines on stdin and stdout: a request `{"id":1,"cmd":"windows"}` gets `{"id":1,"ok":true,...}`
// or `{"id":1,"ok":false,"error":"..."}`, and `{"event":"human"}` comes on its own when the person
// moves the mouse, clicks, scrolls or types while it watches. `{"event":"key"}` tells the app about
// Ctrl while it watches for the double Ctrl of Quick ask.
//
// Every event it posts carries EVENT_TAG in its user data, which is how the watch tells the coworker's
// events from the person's.

import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

let EVENT_TAG: Int64 = 0x5245_5255_4E // "RERUN"
let parentPid = CommandLine.arguments.count > 1 ? Int32(CommandLine.arguments[1]) ?? 0 : 0
let output = FileHandle.standardOutput
let outputLock = NSLock()

func send(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: []) else { return }
    outputLock.lock()
    output.write(data)
    output.write("\n".data(using: .utf8)!)
    outputLock.unlock()
}

struct Failure: Error { let message: String }

// MARK: - Windows

func windowList() -> [[String: Any]] {
    let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    guard let infos = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] else { return [] }
    var windows: [[String: Any]] = []
    for info in infos {
        guard (info[kCGWindowLayer as String] as? Int) == 0 else { continue }
        guard let pid = info[kCGWindowOwnerPID as String] as? Int32, pid != parentPid, pid != getpid() else { continue }
        guard let number = info[kCGWindowNumber as String] as? Int else { continue }
        guard let bounds = info[kCGWindowBounds as String] as? [String: Any] else { continue }
        let width = (bounds["Width"] as? Double) ?? 0
        let height = (bounds["Height"] as? Double) ?? 0
        guard width >= 80, height >= 60 else { continue }
        if let alpha = info[kCGWindowAlpha as String] as? Double, alpha <= 0 { continue }
        let app = (info[kCGWindowOwnerName as String] as? String) ?? ""
        let title = (info[kCGWindowName as String] as? String) ?? ""
        windows.append([
            "id": String(number),
            "pid": Int(pid),
            "app": app,
            "title": title,
            "x": (bounds["X"] as? Double) ?? 0,
            "y": (bounds["Y"] as? Double) ?? 0,
            "width": width,
            "height": height,
        ])
    }
    return windows
}

// The app that receives a click at a point of the screen, whatever its layer (a notification, a dialog,
// the Dock). It comes from Accessibility, which asks the window server: the window list alone cannot
// tell a window that lets clicks through (Vivid's full-screen layer, an overlay of another app) from
// one in the way. The list only names its window, leaving out the ones in `ignore` and the invisible ones.
// It answers `windowId`: the `id` of an answer is the request's.
func windowAt(_ point: CGPoint, ignore: Set<String>) -> [String: Any] {
    let systemWide = AXUIElementCreateSystemWide()
    AXUIElementSetMessagingTimeout(systemWide, 1.0)
    var element: AXUIElement?
    var pid: pid_t = 0
    if AXUIElementCopyElementAtPosition(systemWide, Float(point.x), Float(point.y), &element) == .success, let element, AXUIElementGetPid(element, &pid) == .success {
        let window = topWindow(at: point, ignore: ignore, ownedBy: pid)
        return ["windowId": (window["windowId"] as? String) ?? "", "pid": Int(pid)]
    }
    return topWindow(at: point, ignore: ignore, ownedBy: nil)
}

func topWindow(at point: CGPoint, ignore: Set<String>, ownedBy owner: pid_t?) -> [String: Any] {
    let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    guard let infos = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] else { return [:] }
    for info in infos {
        guard let number = info[kCGWindowNumber as String] as? Int, !ignore.contains(String(number)) else { continue }
        if let owner, (info[kCGWindowOwnerPID as String] as? Int32) != owner { continue }
        if let alpha = info[kCGWindowAlpha as String] as? Double, alpha <= 0 { continue }
        guard let bounds = info[kCGWindowBounds as String] as? [String: Any] else { continue }
        let frame = CGRect(x: (bounds["X"] as? Double) ?? 0, y: (bounds["Y"] as? Double) ?? 0, width: (bounds["Width"] as? Double) ?? 0, height: (bounds["Height"] as? Double) ?? 0)
        guard frame.contains(point) else { continue }
        return ["windowId": String(number), "pid": Int((info[kCGWindowOwnerPID as String] as? Int32) ?? 0)]
    }
    return [:]
}

// MARK: - State of the session

func screenState() -> [String: Any] {
    var locked = false
    if let session = CGSessionCopyCurrentDictionary() as? [String: Any] {
        locked = (session["CGSSessionScreenIsLocked"] as? NSNumber)?.boolValue ?? false
    }
    return ["locked": locked, "displayAsleep": CGDisplayIsAsleep(CGMainDisplayID()) != 0, "accessibility": AXIsProcessTrusted()]
}

// MARK: - The notch

// Each screen by its display id (Electron's `display.id`) and the notch at the top of it, in points:
// the gap between the two strips of menu bar either side of it. Electron cannot tell a notch from a
// plain top edge.
func screenList() -> [[String: Any]] {
    return NSScreen.screens.compactMap { screen in
        guard let id = (screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? NSNumber)?.uint32Value else { return nil }
        var notch: Any = NSNull()
        if screen.safeAreaInsets.top > 0, let left = screen.auxiliaryTopLeftArea, let right = screen.auxiliaryTopRightArea {
            let width = right.minX - left.maxX
            if width > 0 { notch = ["width": Double(width), "height": Double(screen.safeAreaInsets.top)] }
        }
        return ["id": Int(id), "notch": notch]
    }
}

// MARK: - Bringing the window forward

func raise(pid: Int32, title: String, x: Double, y: Double) {
    if let app = NSRunningApplication(processIdentifier: pid) {
        app.activate(options: [])
    }
    let element = AXUIElementCreateApplication(pid)
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, kAXWindowsAttribute as CFString, &value) == .success, let windows = value as? [AXUIElement] else { return }
    var best: AXUIElement?
    for window in windows {
        var titleValue: CFTypeRef?
        AXUIElementCopyAttributeValue(window, kAXTitleAttribute as CFString, &titleValue)
        var positionValue: CFTypeRef?
        AXUIElementCopyAttributeValue(window, kAXPositionAttribute as CFString, &positionValue)
        var point = CGPoint.zero
        if let positionValue, CFGetTypeID(positionValue) == AXValueGetTypeID() { AXValueGetValue(positionValue as! AXValue, .cgPoint, &point) }
        let sameTitle = (titleValue as? String) == title
        let samePlace = abs(point.x - x) < 2 && abs(point.y - y) < 2
        if sameTitle && samePlace { best = window; break }
        if best == nil && (samePlace || sameTitle) { best = window }
    }
    if let best {
        AXUIElementPerformAction(best, kAXRaiseAction as CFString)
        AXUIElementSetAttributeValue(best, kAXMainAttribute as CFString, kCFBooleanTrue)
    }
}

// MARK: - Mouse and keyboard

let source = CGEventSource(stateID: .privateState)

// Every event states its modifiers: left unset, it would take the Cmd of the last combo from the source,
// and a typed text would land as Cmd+text, which writes nothing.
func post(_ event: CGEvent?, flags: CGEventFlags = []) {
    guard let event else { return }
    event.flags = flags
    event.setIntegerValueField(.eventSourceUserData, value: EVENT_TAG)
    event.post(tap: .cghidEventTap)
}

func mouse(_ type: CGEventType, _ point: CGPoint, _ button: CGMouseButton, clicks: Int64 = 1) {
    let event = CGEvent(mouseEventSource: source, mouseType: type, mouseCursorPosition: point, mouseButton: button)
    event?.setIntegerValueField(.mouseEventClickState, value: clicks)
    post(event)
}

func click(_ point: CGPoint, button: String, double: Bool) {
    let (down, up, which): (CGEventType, CGEventType, CGMouseButton) = {
        switch button {
        case "right": return (.rightMouseDown, .rightMouseUp, .right)
        case "middle": return (.otherMouseDown, .otherMouseUp, .center)
        default: return (.leftMouseDown, .leftMouseUp, .left)
        }
    }()
    mouse(.mouseMoved, point, which)
    usleep(30_000)
    mouse(down, point, which, clicks: 1)
    mouse(up, point, which, clicks: 1)
    if double {
        usleep(80_000)
        mouse(down, point, which, clicks: 2)
        mouse(up, point, which, clicks: 2)
    }
}

func drag(from: CGPoint, to: CGPoint) {
    mouse(.mouseMoved, from, .left)
    usleep(30_000)
    mouse(.leftMouseDown, from, .left)
    let steps = 12
    for step in 1...steps {
        let t = CGFloat(step) / CGFloat(steps)
        mouse(.leftMouseDragged, CGPoint(x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t), .left)
        usleep(12_000)
    }
    mouse(.leftMouseUp, to, .left)
}

func scroll(at point: CGPoint, dx: Int32, dy: Int32) {
    mouse(.mouseMoved, point, .left)
    usleep(20_000)
    post(CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 2, wheel1: dy, wheel2: dx, wheel3: 0))
}

// Up to 16 UTF-16 units an event, never splitting a character: half of an emoji types nothing.
func typeText(_ text: String) {
    func typeChunk(_ chunk: [UniChar]) {
        for down in [true, false] {
            let event = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down)
            event?.keyboardSetUnicodeString(stringLength: chunk.count, unicodeString: chunk)
            post(event)
        }
        usleep(8_000)
    }
    var chunk: [UniChar] = []
    for character in text {
        let units = Array(String(character).utf16)
        if !chunk.isEmpty && chunk.count + units.count > 16 {
            typeChunk(chunk)
            chunk = []
        }
        chunk += units
    }
    if !chunk.isEmpty { typeChunk(chunk) }
}

let KEY_CODES: [String: CGKeyCode] = [
    "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15,
    "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29,
    "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44,
    "n": 45, "m": 46, ".": 47, "`": 50,
    "return": 36, "enter": 36, "tab": 48, "space": 49, "backspace": 51, "delete": 117, "del": 117, "forwarddelete": 117, "escape": 53, "esc": 53,
    "left": 123, "right": 124, "down": 125, "up": 126, "arrowleft": 123, "arrowright": 124, "arrowdown": 125, "arrowup": 126,
    "home": 115, "end": 119, "pageup": 116, "page_up": 116, "pagedown": 121, "page_down": 121,
    "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111,
]

func pressCombo(_ combo: String) throws {
    var flags: CGEventFlags = []
    var key: CGKeyCode?
    for part in combo.split(separator: "+").map({ $0.lowercased() }) {
        switch part {
        case "cmd", "command", "super", "meta", "win": flags.insert(.maskCommand)
        case "ctrl", "control": flags.insert(.maskControl)
        case "alt", "option", "opt": flags.insert(.maskAlternate)
        case "shift": flags.insert(.maskShift)
        default:
            guard let code = KEY_CODES[part] else { throw Failure(message: "\"\(part)\" is not a key. Name keys like \"Return\", \"Escape\", \"cmd+a\" or \"shift+Tab\".") }
            key = code
        }
    }
    guard let key else { throw Failure(message: "\"\(combo)\" names no key, only modifiers.") }
    for down in [true, false] {
        post(CGEvent(keyboardEventSource: source, virtualKey: key, keyDown: down), flags: flags)
    }
    usleep(20_000)
}

// MARK: - Watching the person

var tap: CFMachPort?
var lastHuman = Date.distantPast

func startWatch() throws {
    if tap != nil { return }
    let kinds: [CGEventType] = [.mouseMoved, .leftMouseDown, .rightMouseDown, .otherMouseDown, .leftMouseDragged, .rightMouseDragged, .scrollWheel, .keyDown, .flagsChanged]
    let mask = kinds.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << CGEventMask($1.rawValue)) }
    let callback: CGEventTapCallBack = { _, type, event, _ in
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
            return Unmanaged.passUnretained(event)
        }
        if event.getIntegerValueField(.eventSourceUserData) != EVENT_TAG, Date().timeIntervalSince(lastHuman) > 0.25 {
            lastHuman = Date()
            send(["event": "human", "kind": type == .keyDown || type == .flagsChanged ? "keyboard" : "mouse"])
        }
        return Unmanaged.passUnretained(event)
    }
    guard let created = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .listenOnly, eventsOfInterest: mask, callback: callback, userInfo: nil) else {
        throw Failure(message: "Accessibility is off for Rerun.")
    }
    tap = created
    let loopSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, created, 0)
    CFRunLoopAddSource(CFRunLoopGetMain(), loopSource, .commonModes)
    CGEvent.tapEnable(tap: created, enable: true)
}

func stopWatch() {
    guard let current = tap else { return }
    CGEvent.tapEnable(tap: current, enable: false)
    CFMachPortInvalidate(current)
    tap = nil
}

// MARK: - Watching Ctrl

// Ctrl tapped twice opens Quick ask from any app. Only what the app's detector needs leaves the
// helper: Ctrl going down or up, and `other` once for whatever else was pressed in between, never
// which key. The same kind twice in a row is sent once.
var keyTap: CFMachPort?
var lastKey = ""

func sendKey(_ kind: String) {
    if kind == lastKey { return }
    lastKey = kind
    send(["event": "key", "kind": kind])
}

let CONTROL_KEYCODES: Set<Int64> = [59, 62]

func startKeys() throws {
    if keyTap != nil { return }
    // A click or the wheel with Ctrl held (Ctrl+click, zoom) counts as another key.
    let kinds: [CGEventType] = [.keyDown, .flagsChanged, .leftMouseDown, .rightMouseDown, .otherMouseDown, .scrollWheel]
    let mask = kinds.reduce(CGEventMask(0)) { $0 | (CGEventMask(1) << CGEventMask($1.rawValue)) }
    let callback: CGEventTapCallBack = { _, type, event, _ in
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let keyTap { CGEvent.tapEnable(tap: keyTap, enable: true) }
            return Unmanaged.passUnretained(event)
        }
        if event.getIntegerValueField(.eventSourceUserData) == EVENT_TAG { return Unmanaged.passUnretained(event) }
        if type == .flagsChanged && CONTROL_KEYCODES.contains(event.getIntegerValueField(.keyboardEventKeycode)) {
            let others: CGEventFlags = [.maskShift, .maskAlternate, .maskCommand]
            if event.flags.contains(.maskControl) && event.flags.intersection(others).isEmpty { sendKey("down") }
            else if event.flags.contains(.maskControl) { sendKey("other") }
            else { sendKey("up") }
        } else {
            sendKey("other")
        }
        return Unmanaged.passUnretained(event)
    }
    guard let created = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .tailAppendEventTap, options: .listenOnly, eventsOfInterest: mask, callback: callback, userInfo: nil) else {
        throw Failure(message: "Accessibility is off for Rerun.")
    }
    keyTap = created
    lastKey = ""
    let loopSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, created, 0)
    CFRunLoopAddSource(CFRunLoopGetMain(), loopSource, .commonModes)
    CGEvent.tapEnable(tap: created, enable: true)
}

func stopKeys() {
    guard let current = keyTap else { return }
    CGEvent.tapEnable(tap: current, enable: false)
    CFMachPortInvalidate(current)
    keyTap = nil
}

// MARK: - Requests

func number(_ value: Any?) -> Double? { (value as? NSNumber)?.doubleValue }

func handle(_ request: [String: Any]) throws -> [String: Any] {
    switch request["cmd"] as? String {
    case "windows":
        return ["windows": windowList()]
    case "state":
        return screenState()
    case "raise":
        guard let pid = number(request["pid"]) else { throw Failure(message: "raise needs pid") }
        raise(pid: Int32(pid), title: (request["title"] as? String) ?? "", x: number(request["x"]) ?? 0, y: number(request["y"]) ?? 0)
        return [:]
    case "activate":
        guard let pid = number(request["pid"]) else { throw Failure(message: "activate needs pid") }
        NSRunningApplication(processIdentifier: Int32(pid))?.activate(options: [])
        return [:]
    case "click":
        guard let x = number(request["x"]), let y = number(request["y"]) else { throw Failure(message: "click needs x and y") }
        click(CGPoint(x: x, y: y), button: (request["button"] as? String) ?? "left", double: (request["double"] as? Bool) ?? false)
        return [:]
    case "move":
        guard let x = number(request["x"]), let y = number(request["y"]) else { throw Failure(message: "move needs x and y") }
        mouse(.mouseMoved, CGPoint(x: x, y: y), .left)
        return [:]
    case "drag":
        guard let x = number(request["x"]), let y = number(request["y"]), let toX = number(request["toX"]), let toY = number(request["toY"]) else { throw Failure(message: "drag needs x, y, toX and toY") }
        drag(from: CGPoint(x: x, y: y), to: CGPoint(x: toX, y: toY))
        return [:]
    case "scroll":
        guard let x = number(request["x"]), let y = number(request["y"]) else { throw Failure(message: "scroll needs x and y") }
        scroll(at: CGPoint(x: x, y: y), dx: Int32(number(request["dx"]) ?? 0), dy: Int32(number(request["dy"]) ?? 0))
        return [:]
    case "type":
        guard let text = request["text"] as? String else { throw Failure(message: "type needs text") }
        typeText(text)
        return [:]
    case "key":
        guard let combo = request["combo"] as? String else { throw Failure(message: "key needs combo") }
        try pressCombo(combo)
        return [:]
    case "watch":
        if (request["on"] as? Bool) ?? false { try startWatch() } else { stopWatch() }
        return [:]
    case "keys":
        if (request["on"] as? Bool) ?? false { try startKeys() } else { stopKeys() }
        return [:]
    case "windowAt":
        guard let x = number(request["x"]), let y = number(request["y"]) else { throw Failure(message: "windowAt needs x and y") }
        let ignore = Set((request["ignore"] as? [String]) ?? [])
        return windowAt(CGPoint(x: x, y: y), ignore: ignore)
    case "screens":
        return ["screens": screenList()]
    case "cursor":
        let location = CGEvent(source: nil)?.location ?? .zero
        return ["x": location.x, "y": location.y]
    default:
        throw Failure(message: "Unknown command")
    }
}

// Requests are read on a thread of their own and run one by one on the main thread, whose run loop
// also carries the event tap.
Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
        guard let data = line.data(using: .utf8), let request = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
        let id = request["id"] ?? NSNull()
        DispatchQueue.main.async {
            do {
                var answer = try handle(request)
                answer["id"] = id
                answer["ok"] = true
                send(answer)
            } catch let failure as Failure {
                send(["id": id, "ok": false, "error": failure.message])
            } catch {
                send(["id": id, "ok": false, "error": String(describing: error)])
            }
        }
    }
    // Stdin closed: the app is gone. Leaves once the requests already read have answered.
    DispatchQueue.main.async { exit(0) }
}

send(["event": "ready"])
CFRunLoopRun()
