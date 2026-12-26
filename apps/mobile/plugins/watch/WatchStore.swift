import Observation
import SwiftUI
import WidgetKit

// The latest crew the phone sent, kept on disk so the watch shows it at once when it opens.
@MainActor
@Observable
final class WatchStore {
    static let shared = WatchStore()

    private(set) var snapshot: WatchSnapshot?
    var path: [WatchRoute] = []
    // Raised as each face arrives, for the rows that showed without it to draw it.
    private var facesVersion = 0
    private var facesAskedFor: Set<String> = []
    // Where each answer given here stands, by request (`WatchSnapshot.Ask.key`).
    private(set) var answers: [String: WatchAnswerState] = [:]
    // The request each answer on its way to the phone answers, by the id it was sent with.
    private var inFlight: [String: String] = [:]
    // Requests answered from the watch, hidden until the phone sends a crew without them.
    private var settled: Set<String> = []
    // What was just said to the Chief of Staff from here, ahead of the crews the phone sends after it.
    private(set) var chiefSaid: WatchChiefState?

    private init() {
        snapshot = WatchFiles.readSnapshot()
    }

    // An empty one: nobody is signed in on the phone any more.
    func apply(_ data: Data) {
        if data.isEmpty {
            snapshot = nil
            path = []
            answers = [:]
            inFlight = [:]
            settled = []
            chiefSaid = nil
            WatchFiles.clear()
            WidgetCenter.shared.reloadAllTimelines()
            return
        }
        guard let next = try? JSONDecoder().decode(WatchSnapshot.self, from: data), next != snapshot else { return }
        snapshot = next
        let keys = Set(next.asks.map(\.key))
        settled.formIntersection(keys)
        let waiting = Set(inFlight.values)
        answers = answers.filter { keys.contains($0.key) || waiting.contains($0.key) }
        WatchFiles.writeSnapshot(data)
        WidgetCenter.shared.reloadAllTimelines()
        WatchNotifications.shared.register(next.labels)
    }

    func ask(_ id: String, at now: Date) -> WatchAsk? {
        asks(at: now).first { $0.id == id }
    }

    // A notification opens its request straight away, when the watch knows it.
    func open(_ sessionId: String) {
        guard ask(sessionId, at: .now) != nil else { return }
        path = [.ask(sessionId)]
    }

    func answer(_ ask: WatchAsk, with answer: WatchAnswer) {
        let request = answer.request(sessionId: ask.id, toolCallId: ask.toolCallId, workspaceId: snapshot?.workspaceId)
        if let id = request["id"] as? String { inFlight[id] = ask.key }
        answers[ask.key] = .sending
        WatchLink.shared.send(request)
    }

    var chiefExchange: WatchExchange? {
        if let chiefSaid { return WatchExchange(said: chiefSaid.said, reply: chiefSaid.reply) }
        guard let said = snapshot?.chief.said else { return nil }
        return WatchExchange(said: said, reply: snapshot?.chief.reply)
    }

    func say(_ text: String) {
        let id = UUID().uuidString
        chiefSaid = WatchChiefState(id: id, said: text, reply: nil, failure: nil, sending: true)
        var request: [String: Any] = ["kind": "chief", "id": id, "text": text]
        if let workspaceId = snapshot?.workspaceId { request["workspaceId"] = workspaceId }
        WatchLink.shared.send(request)
    }

    func receive(_ outcome: WatchChiefOutcome) {
        guard chiefSaid?.id == outcome.id else { return }
        chiefSaid = WatchChiefState(id: outcome.id, said: outcome.said, reply: outcome.reply, failure: outcome.status == "failed" ? outcome.receipt : nil, sending: false)
    }

    // An answer from a notification's button was not sent from a screen: it settles the request its
    // conversation shows now.
    func receive(_ outcome: WatchOutcome) {
        let shown = snapshot?.asks.first { $0.id == outcome.sessionId }?.key
        guard let key = inFlight.removeValue(forKey: outcome.id) ?? shown else { return }
        switch outcome.status {
        case "sent":
            answers[key] = .sent(outcome.receipt)
        case "answered":
            settle(key, of: outcome.sessionId)
        default:
            answers[key] = .failed(outcome.receipt)
        }
    }

    // The receipt was read: the request leaves the list.
    func settle(_ key: String, of sessionId: String) {
        answers[key] = nil
        settled.insert(key)
        path.removeAll { $0 == .ask(sessionId) }
    }

    // The faces the snapshot names that the watch does not have, asked for once a launch: a watch app
    // installed again lost them.
    func facesToAskFor() -> [String] {
        guard let snapshot else { return [] }
        let names = Set(snapshot.asks.map(\.face) + snapshot.workers.map(\.face))
        let missing = names.filter { !$0.isEmpty && !facesAskedFor.contains($0) && !WatchFiles.hasFace(named: $0) }
        facesAskedFor.formUnion(missing)
        return Array(missing)
    }

    func faceArrived() {
        facesVersion += 1
        WidgetCenter.shared.reloadAllTimelines()
    }

    func asks(at now: Date) -> [WatchAsk] {
        _ = facesVersion
        guard let snapshot else { return [] }
        return snapshot.asks.filter { !settled.contains($0.key) }.map { ask in
            WatchAsk(
                id: ask.id,
                key: ask.key,
                agent: ask.agent,
                chief: ask.chief,
                face: WatchFiles.face(named: ask.face),
                tint: Color(hex: ask.tint),
                conversation: ask.conversation,
                request: ask.request,
                kind: kindOf(ask),
                toolCallId: ask.toolCallId,
                since: WatchDurations.since(ask.since, now: now, locale: snapshot.labels.locale)
            )
        }
    }

    func workers(at now: Date) -> [WatchWorker] {
        _ = facesVersion
        guard let snapshot else { return [] }
        return snapshot.workers.map { worker in
            WatchWorker(
                id: worker.id,
                agent: worker.agent,
                chief: worker.chief,
                face: WatchFiles.face(named: worker.face),
                tint: Color(hex: worker.tint),
                line: worker.line,
                minutes: WatchDurations.since(worker.since, now: now, locale: snapshot.labels.locale)
            )
        }
    }

    private func kindOf(_ ask: WatchSnapshot.Ask) -> WatchAskKind {
        switch ask.kind {
        case "approval": return .approval
        case "question": return .question(options: ask.options)
        case "open": return .open
        default: return .reply
        }
    }
}

enum WatchAnswerState: Equatable {
    case sending
    case sent(String)
    case failed(String)
}

enum WatchAnswer: Equatable {
    case approve
    case deny
    case choose(String)
    case reply(String)

    // As the phone reads it (WatchAnswerRequest of src/watch/watch-link.ts). `workspaceId`: the crew's or the push's.
    func request(sessionId: String, toolCallId: String?, workspaceId: Int? = nil) -> [String: Any] {
        var request: [String: Any] = ["kind": "answer", "id": UUID().uuidString, "sessionId": sessionId]
        if let toolCallId { request["toolCallId"] = toolCallId }
        if let workspaceId { request["workspaceId"] = workspaceId }
        switch self {
        case .approve: request["action"] = "approve"
        case .deny: request["action"] = "deny"
        case .choose(let text), .reply(let text):
            request["action"] = "reply"
            request["text"] = text
        }
        return request
    }
}

struct WatchChiefState: Equatable {
    let id: String
    let said: String
    let reply: String?
    let failure: String?
    let sending: Bool
}

// What the phone says of a message to the Chief of Staff (WatchChiefOutcome of src/watch/watch-link.ts).
struct WatchChiefOutcome {
    let id: String
    let status: String
    let said: String
    let reply: String?
    let receipt: String

    init?(_ payload: [String: Any]) {
        guard payload["kind"] as? String == "chief", let id = payload["id"] as? String, let status = payload["status"] as? String else { return nil }
        self.id = id
        self.status = status
        said = payload["said"] as? String ?? ""
        reply = payload["reply"] as? String
        receipt = payload["receipt"] as? String ?? ""
    }
}

struct WatchOutcome {
    let id: String
    let sessionId: String
    let status: String
    let receipt: String

    init?(_ payload: [String: Any]) {
        guard payload["kind"] as? String == "outcome", let id = payload["id"] as? String, let sessionId = payload["sessionId"] as? String, let status = payload["status"] as? String else { return nil }
        self.id = id
        self.sessionId = sessionId
        self.status = status
        receipt = payload["receipt"] as? String ?? ""
    }
}

enum WatchRoute: Hashable {
    case ask(String)
    case chief
}
