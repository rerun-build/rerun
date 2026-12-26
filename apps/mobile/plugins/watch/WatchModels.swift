import SwiftUI

// What the watch draws, worded on the phone: the watch app carries no translations of its own, like the widgets.

enum WatchAskKind: Equatable {
    case approval
    case question(options: [String])
    case reply
    // An app to connect, which only the phone can do.
    case open
}

struct WatchAsk: Identifiable, Equatable {
    let id: String
    // This request of its conversation: the same conversation asking again is another request.
    let key: String
    let agent: String
    let chief: Bool
    let face: Image?
    let tint: Color
    let conversation: String
    let request: String
    let kind: WatchAskKind
    let toolCallId: String?
    let since: String
}

struct WatchWorker: Identifiable, Equatable {
    let id: String
    let agent: String
    let chief: Bool
    let face: Image?
    let tint: Color
    let line: String
    let minutes: String
}

struct WatchExchange: Equatable {
    let said: String
    let reply: String?
}

struct WatchLabels: Codable, Equatable {
    // The app's language, for the durations the watch words itself.
    let locale: String
    let appName: String
    let needsYou: String
    let atWork: String
    let askChief: String
    let chiefName: String
    let approve: String
    let decline: String
    let reply: String
    let thinking: String
    let settled: String
    let openOnPhone: String
}

// What the phone sends, as it sends it (src/watch/watch-props.ts).
struct WatchSnapshot: Codable, Equatable {
    struct Ask: Codable, Equatable {
        let id: String
        let agentId: String
        let agent: String
        let chief: Bool
        let face: String
        let tint: String
        let conversation: String
        let request: String
        let kind: String
        let options: [String]
        let toolCallId: String?
        let since: String?

        // As the phone keys a row it settled (settledKeyOf of src/components/inbox/inbox.ts).
        var key: String { "\(id)@\(since ?? "")" }
    }

    struct Worker: Codable, Equatable {
        let id: String
        let agent: String
        let chief: Bool
        let face: String
        let tint: String
        let line: String
        let since: String?
    }

    struct Chief: Codable, Equatable {
        let said: String?
        let reply: String?
    }

    struct Complication: Codable, Equatable {
        let headline: String
        let others: String
    }

    // The workspace of this crew, sent back with every request about it.
    let workspaceId: Int?
    let labels: WatchLabels
    let asks: [Ask]
    let workers: [Worker]
    let chief: Chief
    let complication: Complication
}

enum WatchBrand {
    static let indigo = Color(red: 0x4d / 255, green: 0x34 / 255, blue: 0xf7 / 255)
    static let accent = Color(red: 0xa5 / 255, green: 0x97 / 255, blue: 0xff / 255)
}

extension Color {
    // `#rrggbb`, as a coworker's colour is stored; anything else is the brand's.
    init(hex: String) {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let value = UInt32(digits, radix: 16) else {
            self = WatchBrand.indigo
            return
        }
        self.init(red: Double((value >> 16) & 0xff) / 255, green: Double((value >> 8) & 0xff) / 255, blue: Double(value & 0xff) / 255)
    }
}
