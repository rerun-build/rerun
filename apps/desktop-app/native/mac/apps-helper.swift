// The apps of this Mac a coworker may use (Reminders, Calendar, Contacts, Notes, Mail, Messages), for
// the desktop app's main process. It speaks JSON lines on stdin and stdout like the screen helper:
// `{"id":1,"cmd":"status"}` gets `{"id":1,"ok":true,...}` or `{"id":1,"ok":false,"error":"..."}`.
// It runs as a child of the app, so macOS asks Rerun for every permission it needs: EventKit and
// Contacts for their own data, Automation to drive Notes, Mail and Messages, Full Disk Access to read
// the Messages database.

import AppKit
import Contacts
import EventKit
import Foundation
import SQLite3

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

let iso = ISO8601DateFormatter()
func isoString(_ date: Date?) -> Any { date.map { iso.string(from: $0) } ?? NSNull() }
func parseDate(_ value: Any?) -> Date? {
    guard let text = value as? String else { return nil }
    let withFraction = ISO8601DateFormatter()
    withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return iso.date(from: text) ?? withFraction.date(from: text)
}
func string(_ request: [String: Any], _ key: String) -> String? { (request[key] as? String).flatMap { $0.isEmpty ? nil : $0 } }
func int(_ request: [String: Any], _ key: String, _ fallback: Int) -> Int { (request[key] as? NSNumber)?.intValue ?? fallback }
func required(_ request: [String: Any], _ key: String) throws -> String {
    guard let value = string(request, key) else { throw Failure(message: "\(key) is missing") }
    return value
}

// MARK: - Permissions

let store = EKEventStore()
let contactStore = CNContactStore()

let AUTOMATION_TARGETS: [String: String] = ["notes": "com.apple.Notes", "mail": "com.apple.mail", "messages": "com.apple.MobileSMS"]
let MESSAGES_DB = (NSHomeDirectory() as NSString).appendingPathComponent("Library/Messages/chat.db")

func eventKitGranted(_ type: EKEntityType) -> Bool {
    let status = EKEventStore.authorizationStatus(for: type)
    if #available(macOS 14.0, *) { return status == .fullAccess }
    return status.rawValue == 3
}

// Granted, refused, or unknown while the app is not running (macOS only answers about a running app).
func automation(_ bundleId: String, ask: Bool) -> Any {
    let target = NSAppleEventDescriptor(bundleIdentifier: bundleId)
    let status = AEDeterminePermissionToAutomateTarget(target.aeDesc, typeWildCard, typeWildCard, ask)
    if status == noErr { return true }
    if status == OSStatus(procNotFound) { return NSNull() }
    return false
}

func fullDiskAccess() -> Bool {
    guard let handle = FileHandle(forReadingAtPath: MESSAGES_DB) else { return false }
    handle.closeFile()
    return true
}

func status() -> [String: Any] {
    var automations: [String: Any] = [:]
    for (app, bundleId) in AUTOMATION_TARGETS { automations[app] = automation(bundleId, ask: false) }
    return [
        "reminders": eventKitGranted(.reminder),
        "calendars": eventKitGranted(.event),
        "contacts": CNContactStore.authorizationStatus(for: .contacts) == .authorized,
        "automation": automations,
        "fullDiskAccess": fullDiskAccess(),
    ]
}

func wait(_ start: (@escaping (Bool) -> Void) -> Void) -> Bool {
    let done = DispatchSemaphore(value: 0)
    var granted = false
    start { answer in
        granted = answer
        done.signal()
    }
    _ = done.wait(timeout: .now() + 120)
    return granted
}

// The system's own prompt, the first time: an app turned on asks for what it needs.
func ask(_ app: String) throws -> [String: Any] {
    switch app {
    case "reminders":
        _ = wait { reply in
            if #available(macOS 14.0, *) { store.requestFullAccessToReminders { granted, _ in reply(granted) } } else { store.requestAccess(to: .reminder) { granted, _ in reply(granted) } }
        }
    case "calendar":
        _ = wait { reply in
            if #available(macOS 14.0, *) { store.requestFullAccessToEvents { granted, _ in reply(granted) } } else { store.requestAccess(to: .event) { granted, _ in reply(granted) } }
        }
    case "contacts":
        _ = wait { reply in contactStore.requestAccess(for: .contacts) { granted, _ in reply(granted) } }
    case "notes", "mail", "messages":
        guard let bundleId = AUTOMATION_TARGETS[app] else { break }
        launchHidden(bundleId)
        return ["automation": automation(bundleId, ask: true)]
    default:
        throw Failure(message: "Unknown app")
    }
    return [:]
}

// macOS answers about Automation only for a running app: started without coming to the front.
func launchHidden(_ bundleId: String) {
    if !NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).isEmpty { return }
    guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: bundleId) else { return }
    let configuration = NSWorkspace.OpenConfiguration()
    configuration.activates = false
    configuration.hides = true
    let done = DispatchSemaphore(value: 0)
    NSWorkspace.shared.openApplication(at: url, configuration: configuration) { _, _ in done.signal() }
    _ = done.wait(timeout: .now() + 20)
    Thread.sleep(forTimeInterval: 1)
}

// MARK: - Reminders and Calendar (EventKit)

func calendarNamed(_ title: String?, for type: EKEntityType) throws -> EKCalendar? {
    guard let title = title else { return nil }
    guard let found = store.calendars(for: type).first(where: { $0.title.localizedCaseInsensitiveCompare(title) == .orderedSame }) else {
        throw Failure(message: "No \(type == .reminder ? "list" : "calendar") named \(title) on this Mac.")
    }
    return found
}

func calendars(_ type: EKEntityType) -> [String: Any] {
    ["items": store.calendars(for: type).map { ["id": $0.calendarIdentifier, "title": $0.title, "account": $0.source.title, "writable": $0.allowsContentModifications] }]
}

func reminderJSON(_ reminder: EKReminder) -> [String: Any] {
    [
        "id": reminder.calendarItemIdentifier,
        "title": reminder.title ?? "",
        "list": reminder.calendar.title,
        "due": isoString(reminder.dueDateComponents?.date),
        "completed": reminder.isCompleted,
        "notes": reminder.notes ?? "",
    ]
}

func reminders(_ request: [String: Any]) throws -> [String: Any] {
    let lists = try calendarNamed(string(request, "list"), for: .reminder).map { [$0] }
    let predicate = (request["includeCompleted"] as? Bool) == true ? store.predicateForReminders(in: lists) : store.predicateForIncompleteReminders(withDueDateStarting: nil, ending: nil, calendars: lists)
    let done = DispatchSemaphore(value: 0)
    var found: [EKReminder] = []
    store.fetchReminders(matching: predicate) { items in
        found = items ?? []
        done.signal()
    }
    _ = done.wait(timeout: .now() + 30)
    return ["items": found.prefix(int(request, "limit", 50)).map(reminderJSON)]
}

func createReminder(_ request: [String: Any]) throws -> [String: Any] {
    let reminder = EKReminder(eventStore: store)
    reminder.title = try required(request, "title")
    reminder.calendar = try calendarNamed(string(request, "list"), for: .reminder) ?? store.defaultCalendarForNewReminders()
    if let due = parseDate(request["due"]) {
        reminder.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .timeZone], from: due)
        reminder.addAlarm(EKAlarm(absoluteDate: due))
    }
    reminder.notes = string(request, "notes")
    try store.save(reminder, commit: true)
    return ["item": reminderJSON(reminder)]
}

func completeReminder(_ request: [String: Any]) throws -> [String: Any] {
    guard let reminder = store.calendarItem(withIdentifier: try required(request, "id")) as? EKReminder else { throw Failure(message: "No reminder with this id on this Mac.") }
    reminder.isCompleted = true
    try store.save(reminder, commit: true)
    return ["item": reminderJSON(reminder)]
}

func eventJSON(_ event: EKEvent) -> [String: Any] {
    [
        "id": event.eventIdentifier ?? "",
        "title": event.title ?? "",
        "start": isoString(event.startDate),
        "end": isoString(event.endDate),
        "allDay": event.isAllDay,
        "calendar": event.calendar.title,
        "location": event.location ?? "",
        "notes": event.notes ?? "",
    ]
}

func events(_ request: [String: Any]) throws -> [String: Any] {
    guard let from = parseDate(request["from"]), let to = parseDate(request["to"]) else { throw Failure(message: "from and to are needed") }
    let chosen = try calendarNamed(string(request, "calendar"), for: .event).map { [$0] }
    let found = store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: chosen)).sorted { $0.startDate < $1.startDate }
    return ["items": found.prefix(int(request, "limit", 50)).map(eventJSON)]
}

func createEvent(_ request: [String: Any]) throws -> [String: Any] {
    guard let start = parseDate(request["start"]), let end = parseDate(request["end"]) else { throw Failure(message: "start and end are needed") }
    let event = EKEvent(eventStore: store)
    event.title = try required(request, "title")
    event.startDate = start
    event.endDate = end
    event.isAllDay = (request["allDay"] as? Bool) ?? false
    event.location = string(request, "location")
    event.notes = string(request, "notes")
    event.calendar = try calendarNamed(string(request, "calendar"), for: .event) ?? store.defaultCalendarForNewEvents
    try store.save(event, span: .thisEvent, commit: true)
    return ["item": eventJSON(event)]
}

// MARK: - Contacts

func searchContacts(_ request: [String: Any]) throws -> [String: Any] {
    let query = try required(request, "query")
    let keys = [CNContactGivenNameKey, CNContactFamilyNameKey, CNContactOrganizationNameKey, CNContactPhoneNumbersKey, CNContactEmailAddressesKey, CNContactIdentifierKey] as [CNKeyDescriptor]
    let digits = query.filter(\.isNumber)
    let predicate: NSPredicate
    if query.contains("@") {
        predicate = CNContact.predicateForContacts(matchingEmailAddress: query)
    } else if digits.count >= 6 && digits.count * 2 >= query.count {
        predicate = CNContact.predicateForContacts(matching: CNPhoneNumber(stringValue: query))
    } else {
        predicate = CNContact.predicateForContacts(matchingName: query)
    }
    let found = try contactStore.unifiedContacts(matching: predicate, keysToFetch: keys)
    return [
        "items": found.prefix(int(request, "limit", 10)).map { contact in
            [
                "id": contact.identifier,
                "name": [contact.givenName, contact.familyName].filter { !$0.isEmpty }.joined(separator: " "),
                "organization": contact.organizationName,
                "phones": contact.phoneNumbers.map { $0.value.stringValue },
                "emails": contact.emailAddresses.map { $0.value as String },
            ] as [String: Any]
        },
    ]
}

// MARK: - Notes, Mail, Messages (AppleScript)

let FIELD = "\u{1F}"
let RECORD = "\u{1E}"

func literal(_ text: String) -> String {
    "\"" + text.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"") + "\""
}

func html(_ text: String) -> String {
    text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;").components(separatedBy: "\n").map { "<div>\($0.isEmpty ? "<br>" : $0)</div>" }.joined()
}

// Scripts run on the main thread, where NSAppleScript belongs. Dates come back as seconds from now,
// which reads the same whatever the Mac's language.
func runScript(_ source: String) throws -> String {
    var answer = ""
    var failure: String?
    DispatchQueue.main.sync {
        var error: NSDictionary?
        let result = NSAppleScript(source: source)?.executeAndReturnError(&error)
        if let error = error {
            let number = (error[NSAppleScript.errorNumber] as? NSNumber)?.intValue ?? 0
            failure = number == -1743 ? "Automation is off for Rerun on this Mac (System Settings › Privacy & Security › Automation)." : (error[NSAppleScript.errorMessage] as? String) ?? "The script failed."
        } else {
            answer = result?.stringValue ?? ""
        }
    }
    if let failure = failure { throw Failure(message: failure) }
    return answer
}

func rows(_ text: String) -> [[String]] {
    text.components(separatedBy: RECORD).filter { !$0.isEmpty }.map { $0.components(separatedBy: FIELD) }
}

func dateFromOffset(_ text: String) -> Any { Double(text).map { isoString(Date().addingTimeInterval($0)) } ?? NSNull() }

let SEPARATORS = "set F to character id 31\nset R to character id 30\nset out to \"\"\n"

func searchNotes(_ request: [String: Any]) throws -> [String: Any] {
    let filter = string(request, "query").map { "(every note whose name contains \(literal($0)) or plaintext contains \(literal($0)))" } ?? "every note"
    let script = """
    tell application "Notes"
    \(SEPARATORS)set found to \(filter)
    set n to 0
    repeat with x in found
    set n to n + 1
    if n > \(int(request, "limit", 20)) then exit repeat
    set out to out & (id of x) & F & (name of x) & F & ((modification date of x) - (current date)) & F & (name of container of x) & R
    end repeat
    return out
    end tell
    """
    return ["items": rows(try runScript(script)).map { ["id": $0[0], "title": $0[safe: 1] ?? "", "modified": dateFromOffset($0[safe: 2] ?? ""), "folder": $0[safe: 3] ?? ""] }]
}

func readNote(_ request: [String: Any]) throws -> [String: Any] {
    let script = """
    tell application "Notes"
    \(SEPARATORS)set x to note id \(literal(try required(request, "id")))
    return (name of x) & F & (name of container of x) & F & (plaintext of x)
    end tell
    """
    let fields = try runScript(script).components(separatedBy: FIELD)
    return ["title": fields[0], "folder": fields[safe: 1] ?? "", "text": fields.dropFirst(2).joined(separator: FIELD)]
}

func createNote(_ request: [String: Any]) throws -> [String: Any] {
    let title = try required(request, "title")
    let body = "<div><h1>\(html(title).replacingOccurrences(of: "<div>", with: "").replacingOccurrences(of: "</div>", with: ""))</h1></div>" + html((request["body"] as? String) ?? "")
    let place = string(request, "folder").map { "at folder \(literal($0)) " } ?? ""
    let script = """
    tell application "Notes"
    set x to make new note \(place)with properties {body:\(literal(body))}
    return id of x
    end tell
    """
    return ["id": try runScript(script), "title": title]
}

func appendNote(_ request: [String: Any]) throws -> [String: Any] {
    let id = try required(request, "id")
    let script = """
    tell application "Notes"
    set x to note id \(literal(id))
    set body of x to (body of x) & \(literal(html(try required(request, "text"))))
    return name of x
    end tell
    """
    return ["id": id, "title": try runScript(script)]
}

// Sets `mb`: the mailbox of that name in an account (iCloud, Gmail…), else on this Mac; the inbox
// when none is named.
func mailbox(_ name: String?) -> String {
    guard let name = name else { return "set mb to inbox\n" }
    return """
    set mb to missing value
    repeat with a in accounts
    if exists mailbox \(literal(name)) of a then
    set mb to mailbox \(literal(name)) of a
    exit repeat
    end if
    end repeat
    if mb is missing value then set mb to mailbox \(literal(name))

    """
}

func searchMail(_ request: [String: Any]) throws -> [String: Any] {
    let filter = string(request, "query").map { "(messages of mb whose subject contains \(literal($0)) or sender contains \(literal($0)))" } ?? "messages of mb"
    let script = """
    tell application "Mail"
    \(SEPARATORS)\(mailbox(string(request, "mailbox")))set found to \(filter)
    set n to 0
    repeat with x in found
    set n to n + 1
    if n > \(int(request, "limit", 20)) then exit repeat
    set out to out & (id of x) & F & (subject of x) & F & (sender of x) & F & ((date received of x) - (current date)) & F & (read status of x) & R
    end repeat
    return out
    end tell
    """
    let boxName = string(request, "mailbox") ?? "inbox"
    return ["items": rows(try runScript(script)).map { ["id": "\(boxName):\($0[0])", "subject": $0[safe: 1] ?? "", "from": $0[safe: 2] ?? "", "received": dateFromOffset($0[safe: 3] ?? ""), "read": $0[safe: 4] == "true"] }]
}

func readMail(_ request: [String: Any]) throws -> [String: Any] {
    let id = try required(request, "id")
    guard let colon = id.lastIndex(of: ":"), let number = Int(id[id.index(after: colon)...]) else { throw Failure(message: "Not a message id from mail.search.") }
    let boxName = String(id[..<colon])
    let script = """
    tell application "Mail"
    \(SEPARATORS)\(mailbox(boxName == "inbox" ? nil : boxName))set x to first message of mb whose id is \(number)
    set tos to ""
    repeat with r in to recipients of x
    set tos to tos & (address of r) & ", "
    end repeat
    return (subject of x) & F & (sender of x) & F & tos & F & ((date received of x) - (current date)) & F & (content of x)
    end tell
    """
    let fields = try runScript(script).components(separatedBy: FIELD)
    return ["subject": fields[0], "from": fields[safe: 1] ?? "", "to": fields[safe: 2] ?? "", "received": dateFromOffset(fields[safe: 3] ?? ""), "text": fields.dropFirst(4).joined(separator: FIELD)]
}

// A draft left open in Mail for the person to read and send: never sent from here.
func draftMail(_ request: [String: Any]) throws -> [String: Any] {
    let recipients = { (kind: String, list: [String]) in list.map { "make new \(kind) recipient at end of \(kind) recipients with properties {address:\(literal($0))}" }.joined(separator: "\n") }
    let script = """
    tell application "Mail"
    set m to make new outgoing message with properties {subject:\(literal((request["subject"] as? String) ?? "")), content:\(literal((request["body"] as? String) ?? "")), visible:true}
    tell m
    \(recipients("to", (request["to"] as? [String]) ?? []))
    \(recipients("cc", (request["cc"] as? [String]) ?? []))
    end tell
    activate
    return "drafted"
    end tell
    """
    _ = try runScript(script)
    return ["drafted": true]
}

// iMessage first; SMS through the iPhone when the address has no iMessage.
func sendMessage(_ request: [String: Any]) throws -> [String: Any] {
    let to = literal(try required(request, "to"))
    let text = literal(try required(request, "text"))
    let script = """
    tell application "Messages"
    try
    send \(text) to participant \(to) of (1st account whose service type = iMessage)
    return "iMessage"
    on error
    send \(text) to participant \(to) of (1st account whose service type = SMS)
    return "SMS"
    end try
    end tell
    """
    return ["sent": true, "service": try runScript(script)]
}

// MARK: - Messages database (read only)

func openMessages() throws -> OpaquePointer {
    var db: OpaquePointer?
    guard sqlite3_open_v2(MESSAGES_DB, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK, let opened = db else {
        sqlite3_close(db)
        throw Failure(message: "Full Disk Access is off for Rerun on this Mac (System Settings › Privacy & Security › Full Disk Access).")
    }
    return opened
}

func query(_ db: OpaquePointer, _ sql: String, _ bind: [Any], _ row: (OpaquePointer) -> [String: Any]) throws -> [[String: Any]] {
    var statement: OpaquePointer?
    guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK, let prepared = statement else { throw Failure(message: String(cString: sqlite3_errmsg(db))) }
    defer { sqlite3_finalize(prepared) }
    let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    for (index, value) in bind.enumerated() {
        if let number = value as? Int { sqlite3_bind_int64(prepared, Int32(index + 1), Int64(number)) } else { sqlite3_bind_text(prepared, Int32(index + 1), "\(value)", -1, transient) }
    }
    var out: [[String: Any]] = []
    while sqlite3_step(prepared) == SQLITE_ROW { out.append(row(prepared)) }
    return out
}

func text(_ statement: OpaquePointer, _ column: Int32) -> String { sqlite3_column_text(statement, column).map { String(cString: $0) } ?? "" }

// Message dates count from 2001, in nanoseconds since macOS 10.13.
func messageDate(_ raw: Int64) -> Any {
    let seconds = raw > 1_000_000_000_000 ? Double(raw) / 1_000_000_000 : Double(raw)
    return isoString(Date(timeIntervalSinceReferenceDate: seconds))
}

// Since macOS 13 the text often lives only in `attributedBody`, an archived NSAttributedString: its
// string follows the `NSString` class name, after five bytes, prefixed by its length.
func attributedText(_ data: Data) -> String? {
    guard let marker = data.range(of: Data("NSString".utf8)) else { return nil }
    var index = marker.upperBound + 5
    guard index < data.count else { return nil }
    var length = Int(data[index])
    index += 1
    if length == 0x81, index + 2 <= data.count {
        length = Int(data[index]) | Int(data[index + 1]) << 8
        index += 2
    }
    guard length > 0, index + length <= data.count else { return nil }
    return String(data: data.subdata(in: index..<(index + length)), encoding: .utf8)
}

func chats(_ request: [String: Any]) throws -> [String: Any] {
    let db = try openMessages()
    defer { sqlite3_close(db) }
    let sql = """
    SELECT c.chat_identifier, c.display_name, MAX(m.date),
      (SELECT group_concat(h.id, ', ') FROM chat_handle_join chj JOIN handle h ON h.ROWID = chj.handle_id WHERE chj.chat_id = c.ROWID)
    FROM chat c JOIN chat_message_join cmj ON cmj.chat_id = c.ROWID JOIN message m ON m.ROWID = cmj.message_id
    GROUP BY c.ROWID ORDER BY MAX(m.date) DESC LIMIT ?
    """
    let items = try query(db, sql, [int(request, "limit", 20)]) { row in
        ["chat": text(row, 0), "name": text(row, 1), "lastMessage": messageDate(sqlite3_column_int64(row, 2)), "with": text(row, 3)]
    }
    return ["items": items]
}

func readChat(_ request: [String: Any]) throws -> [String: Any] {
    let db = try openMessages()
    defer { sqlite3_close(db) }
    let sql = """
    SELECT m.text, m.attributedBody, m.is_from_me, m.date, h.id
    FROM message m JOIN chat_message_join cmj ON cmj.message_id = m.ROWID JOIN chat c ON c.ROWID = cmj.chat_id
    LEFT JOIN handle h ON h.ROWID = m.handle_id
    WHERE c.chat_identifier = ? ORDER BY m.date DESC LIMIT ?
    """
    let items = try query(db, sql, [try required(request, "chat"), int(request, "limit", 30)]) { row -> [String: Any] in
        var body = text(row, 0)
        if body.isEmpty, let blob = sqlite3_column_blob(row, 1) {
            body = attributedText(Data(bytes: blob, count: Int(sqlite3_column_bytes(row, 1)))) ?? ""
        }
        return ["text": body, "fromMe": sqlite3_column_int(row, 2) == 1, "at": messageDate(sqlite3_column_int64(row, 3)), "from": text(row, 4)]
    }
    return ["items": Array(items.reversed())]
}

// MARK: - Requests

func call(_ request: [String: Any]) throws -> [String: Any] {
    switch request["action"] as? String {
    case "reminders.lists": return calendars(.reminder)
    case "reminders.list": return try reminders(request)
    case "reminders.create": return try createReminder(request)
    case "reminders.complete": return try completeReminder(request)
    case "calendar.calendars": return calendars(.event)
    case "calendar.events": return try events(request)
    case "calendar.create": return try createEvent(request)
    case "contacts.search": return try searchContacts(request)
    case "notes.search": return try searchNotes(request)
    case "notes.read": return try readNote(request)
    case "notes.create": return try createNote(request)
    case "notes.append": return try appendNote(request)
    case "mail.search": return try searchMail(request)
    case "mail.read": return try readMail(request)
    case "mail.draft": return try draftMail(request)
    case "messages.chats": return try chats(request)
    case "messages.read": return try readChat(request)
    case "messages.send": return try sendMessage(request)
    default: throw Failure(message: "Unknown action")
    }
}

// An app's own icon as a PNG data URL, drawn here rather than by Electron: `app.getFileIcon`, asked
// for several apps at once, crashed the app (RER-1457). AppKit draws on the main thread.
func icon(_ path: String) throws -> [String: Any] {
    guard FileManager.default.fileExists(atPath: path) else { throw Failure(message: "No app at \(path)") }
    let side = 64
    var png: Data?
    DispatchQueue.main.sync {
        let image = NSWorkspace.shared.icon(forFile: path)
        guard let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return }
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
        image.draw(in: NSRect(x: 0, y: 0, width: side, height: side))
        NSGraphicsContext.restoreGraphicsState()
        png = bitmap.representation(using: .png, properties: [:])
    }
    guard let png = png else { throw Failure(message: "No icon for \(path)") }
    return ["dataUrl": "data:image/png;base64,\(png.base64EncodedString())"]
}

func handle(_ request: [String: Any]) throws -> [String: Any] {
    switch request["cmd"] as? String {
    case "status": return status()
    case "icon": return try icon(try required(request, "path"))
    case "ask": return try ask(try required(request, "app"))
    case "call":
        guard let body = request["call"] as? [String: Any] else { throw Failure(message: "call is missing") }
        return ["data": try call(body)]
    default: throw Failure(message: "Unknown command")
    }
}

extension Array {
    subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}

// Requests are read on a thread of their own and run one by one on a queue of their own; the main
// thread keeps its run loop for the scripts.
let work = DispatchQueue(label: "build.rerun.apps-helper")
Thread.detachNewThread {
    while let line = readLine(strippingNewline: true) {
        guard let data = line.data(using: .utf8), let request = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { continue }
        let id = request["id"] ?? NSNull()
        work.async {
            do {
                var answer = try handle(request)
                answer["id"] = id
                answer["ok"] = true
                send(answer)
            } catch let failure as Failure {
                send(["id": id, "ok": false, "error": failure.message])
            } catch {
                send(["id": id, "ok": false, "error": error.localizedDescription])
            }
        }
    }
    // Stdin closed: the app is gone. Leaves once the requests already read have answered.
    work.async { exit(0) }
}

send(["event": "ready"])
CFRunLoopRun()
