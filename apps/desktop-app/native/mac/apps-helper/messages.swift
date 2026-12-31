// The database Messages keeps on this Mac, read only: its conversations, what was said in one, and what
// arrives, told to the app as it happens (`{"event":"messages.changed"}`) so nothing has to poll.

import Contacts
import Foundation
import SQLite3

// Another database can be named after the parent's pid, for a trial on made-up messages.
let MESSAGES_DB = CommandLine.arguments[safe: 2] ?? (NSHomeDirectory() as NSString).appendingPathComponent("Library/Messages/chat.db")

func openMessages() throws -> OpaquePointer {
    var db: OpaquePointer?
    guard sqlite3_open_v2(MESSAGES_DB, &db, SQLITE_OPEN_READONLY, nil) == SQLITE_OK, let opened = db else {
        sqlite3_close(db)
        throw Failure(message: "Full Disk Access is off for Rerun on this Mac (System Settings › Privacy & Security › Full Disk Access).")
    }
    sqlite3_busy_timeout(opened, 2000)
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

func messageText(_ row: OpaquePointer, _ plain: Int32, _ attributed: Int32) -> String {
    let body = text(row, plain)
    guard body.isEmpty, let blob = sqlite3_column_blob(row, attributed) else { return body }
    return attributedText(Data(bytes: blob, count: Int(sqlite3_column_bytes(row, attributed)))) ?? ""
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
        return ["text": messageText(row, 0, 1), "fromMe": sqlite3_column_int(row, 2) == 1, "at": messageDate(sqlite3_column_int64(row, 3)), "from": text(row, 4)]
    }
    return ["items": Array(items.reversed())]
}

// MARK: - Names

// The names Contacts gives to numbers and addresses, each looked up once per request.
final class HandleNames {
    private let allowed: Bool
    private var known: [String: String] = [:]

    init(allowed: Bool) { self.allowed = allowed && CNContactStore.authorizationStatus(for: .contacts) == .authorized }

    func name(_ handle: String) -> String? {
        guard allowed, !handle.isEmpty else { return nil }
        if let name = known[handle] { return name.isEmpty ? nil : name }
        let predicate = handle.contains("@") ? CNContact.predicateForContacts(matchingEmailAddress: handle) : CNContact.predicateForContacts(matching: CNPhoneNumber(stringValue: handle))
        let keys = [CNContactGivenNameKey, CNContactFamilyNameKey, CNContactOrganizationNameKey] as [CNKeyDescriptor]
        let contact = (try? contactStore.unifiedContacts(matching: predicate, keysToFetch: keys))?.first
        let person = contact.map { [$0.givenName, $0.familyName].filter { !$0.isEmpty }.joined(separator: " ") } ?? ""
        let name = person.isEmpty ? contact?.organizationName ?? "" : person
        known[handle] = name
        return name.isEmpty ? nil : name
    }
}

let GROUP_STYLE: Int32 = 43
let MEMBERS = "(SELECT group_concat(h2.id, char(31)) FROM chat_handle_join chj JOIN handle h2 ON h2.ROWID = chj.handle_id WHERE chj.chat_id = c.ROWID)"

func parts(_ joined: String) -> [String] { joined.components(separatedBy: FIELD).filter { !$0.isEmpty } }

// A group nobody named goes by its members, as Messages shows it.
func chatName(_ identifier: String, _ displayName: String, _ members: String, _ names: HandleNames) -> String {
    if !displayName.isEmpty { return displayName }
    let people = parts(members)
    return people.isEmpty ? names.name(identifier) ?? identifier : people.map { names.name($0) ?? $0 }.joined(separator: ", ")
}

// The same person or group once, though Messages keeps one conversation per service.
func listChats(names allowed: Bool) throws -> [String: Any] {
    let db = try openMessages()
    defer { sqlite3_close(db) }
    let names = HandleNames(allowed: allowed)
    let sql = """
    SELECT c.chat_identifier, MAX(COALESCE(c.display_name, '')), MAX(c.style), \(MEMBERS), MAX(m.date)
    FROM chat c JOIN chat_message_join cmj ON cmj.chat_id = c.ROWID JOIN message m ON m.ROWID = cmj.message_id
    WHERE c.chat_identifier <> '' GROUP BY c.chat_identifier ORDER BY MAX(m.date) DESC LIMIT 200
    """
    let items = try query(db, sql, []) { row -> [String: Any] in
        let identifier = text(row, 0)
        let group = sqlite3_column_int(row, 2) == GROUP_STYLE
        let name = chatName(identifier, text(row, 1), text(row, 3), names)
        var chat: [String: Any] = ["id": identifier, "name": name, "group": group]
        if !group && name != identifier { chat["handle"] = identifier }
        return chat
    }
    return ["chats": items]
}

// MARK: - What arrives

// The messages received after a row, oldest first, without what the owner sent, the reactions, the
// stickers put on a message and the events of a group. `last` is the last row read: with no `after`, only
// that, the place to start from. A row whose conversation is not written yet has an empty `chat`.
func receivedMessages(after: Int?, names allowed: Bool) throws -> [String: Any] {
    messagesWatch.start()
    let db = try openMessages()
    defer { sqlite3_close(db) }
    sqlite3_exec(db, "BEGIN", nil, nil, nil)
    let last = try query(db, "SELECT COALESCE(MAX(ROWID), 0) FROM message", []) { ["row": Int(sqlite3_column_int64($0, 0))] }.first?["row"] ?? 0
    guard let after = after else { return ["last": last, "items": []] }
    let names = HandleNames(allowed: allowed)
    let own = Set(try query(db, "SELECT DISTINCT account_login FROM chat WHERE account_login IS NOT NULL", []) { ["login": text($0, 0)] }.compactMap { ($0["login"] as? String).map(address) }.filter { !$0.isEmpty })
    let sql = """
    SELECT m.ROWID, m.guid, m.text, m.attributedBody, m.date, COALESCE(h.id, ''), COALESCE(m.service, ''), COALESCE(c.chat_identifier, ''), COALESCE(c.display_name, ''), c.style, \(MEMBERS),
      (SELECT group_concat(COALESCE(a.transfer_name, a.mime_type, 'attachment'), char(31)) FROM message_attachment_join maj JOIN attachment a ON a.ROWID = maj.attachment_id WHERE maj.message_id = m.ROWID)
    FROM message m LEFT JOIN chat_message_join cmj ON cmj.message_id = m.ROWID LEFT JOIN chat c ON c.ROWID = cmj.chat_id
    LEFT JOIN handle h ON h.ROWID = m.handle_id
    WHERE m.ROWID > ? AND m.is_from_me = 0 AND m.item_type = 0 AND COALESCE(m.associated_message_type, 0) < 1000
    GROUP BY m.ROWID ORDER BY m.ROWID LIMIT 50
    """
    let items = try query(db, sql, [after]) { row -> [String: Any] in
        let handle = text(row, 5)
        let chat = text(row, 7)
        var item: [String: Any] = [
            "row": Int(sqlite3_column_int64(row, 0)),
            "id": text(row, 1),
            "text": messageText(row, 2, 3).replacingOccurrences(of: "\u{FFFC}", with: "").trimmingCharacters(in: .whitespacesAndNewlines),
            "at": messageDate(sqlite3_column_int64(row, 4)),
            "handle": handle,
            "service": text(row, 6),
            "chat": chat,
            "chatName": chat.isEmpty ? "" : chatName(chat, text(row, 8), text(row, 10), names),
            "group": sqlite3_column_int(row, 9) == GROUP_STYLE,
            "own": own.contains(address(handle)),
            "attachments": parts(text(row, 11)),
        ]
        if let name = names.name(handle) { item["name"] = name }
        return item
    }
    return ["last": last, "items": items]
}

// `E:me@example.com` and `P:+15551234` are how Messages names the owner's own accounts.
func address(_ login: String) -> String {
    let bare = login.hasPrefix("E:") || login.hasPrefix("P:") ? String(login.dropFirst(2)) : login
    return bare.lowercased()
}

// Says that the database changed, at most twice a second. The database and its log are watched one by one:
// FSEvents only tells of a file once it is closed, and Messages keeps both open. The shared memory file
// beside them is left out, since reading the database touches it. Started again at each read, which picks
// up a log that was not there yet or was replaced.
final class MessagesWatch {
    private let queue = DispatchQueue(label: "build.rerun.messages-watch")
    private var sources: [String: DispatchSourceFileSystemObject] = [:]
    private var telling = false

    func start() { queue.sync { for path in [MESSAGES_DB, MESSAGES_DB + "-wal"] where sources[path] == nil { watch(path) } } }

    func stop() {
        queue.sync {
            for source in sources.values { source.cancel() }
            sources = [:]
        }
    }

    private func watch(_ path: String) {
        let file = open(path, O_EVTONLY)
        guard file >= 0 else { return }
        let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor: file, eventMask: [.write, .extend, .delete, .rename], queue: queue)
        source.setEventHandler { [weak self, weak source] in
            guard let self = self, let source = source else { return }
            if !source.data.isDisjoint(with: [.delete, .rename]) {
                source.cancel()
                self.sources[path] = nil
            }
            self.tell()
        }
        source.setCancelHandler { close(file) }
        sources[path] = source
        source.resume()
    }

    private func tell() {
        if telling { return }
        telling = true
        queue.asyncAfter(deadline: .now() + 0.5) {
            self.telling = false
            if !self.sources.isEmpty { send(["event": "messages.changed"]) }
        }
    }
}

let messagesWatch = MessagesWatch()
