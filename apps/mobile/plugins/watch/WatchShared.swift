import SwiftUI
import UIKit

// What the watch app and its complication (plugins/watch-complication) both compile: the crew on disk,
// the durations, the faces.

// A coworker's block from the front, or the Chief of Staff's orb: never a block.
struct WatchFace: View {
    let image: Image?
    let tint: Color
    let size: CGFloat
    var chief = false

    var body: some View {
        Group {
            if chief {
                WatchChiefOrb(size: size)
            } else if let image {
                image.resizable().scaledToFill()
            } else {
                Circle().fill(tint.gradient)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
    }
}

// The Chief of Staff's orb at rest, as the phone draws it (src/components/orb/ForemanOrb.tsx): an indigo glass
// ball, two round eyes on a dark plate. Measures are the phone's, on its 80 pt ball.
struct WatchChiefOrb: View {
    let size: CGFloat

    private static let glass = Gradient(stops: [
        .init(color: Color(hex: "#e3deff"), location: 0),
        .init(color: Color(hex: "#a99bff"), location: 0.2),
        .init(color: Color(hex: "#4d34f7"), location: 0.5),
        .init(color: Color(hex: "#2a1ab0"), location: 0.8),
        .init(color: Color(hex: "#120a5c"), location: 1),
    ])

    var body: some View {
        // The phone draws the face of a small ball larger, to keep its eyes readable.
        let unit = size / 80 * (size < 40 ? 1.7 : 1.4)
        ZStack {
            Circle().fill(RadialGradient(gradient: Self.glass, center: UnitPoint(x: 0.35, y: 0.3), startRadius: 0, endRadius: size * 0.775))
            Ellipse()
                .fill(LinearGradient(colors: [.white.opacity(0.9), .white.opacity(0)], startPoint: .top, endPoint: .bottom))
                .frame(width: size * 0.42, height: size * 0.21)
                .rotationEffect(.degrees(-24))
                .offset(x: -size * 0.16, y: -size * 0.3)
            RoundedRectangle(cornerRadius: 6 * unit)
                .fill(LinearGradient(colors: [Color(hex: "#130b52"), Color(hex: "#05021f")], startPoint: .top, endPoint: .bottom))
                .frame(width: 27 * unit, height: 14 * unit)
            HStack(spacing: 7 * unit) {
                Circle().fill(Color(hex: "#b9adff"))
                Circle().fill(Color(hex: "#b9adff"))
            }
            .frame(width: 17 * unit, height: 5 * unit)
            Circle().strokeBorder(.white.opacity(0.6), lineWidth: max(0.5, size / 80 * 0.7))
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
    }
}

// How long ago, in the app's language: « 4 min », « 2 hr ».
enum WatchDurations {
    private static let iso: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()

    static func date(_ value: String?) -> Date? {
        guard let value else { return nil }
        return iso.date(from: value) ?? ISO8601DateFormatter().date(from: value)
    }

    static func since(_ value: String?, now: Date, locale: String) -> String {
        guard let start = date(value) else { return "" }
        let formatter = DateComponentsFormatter()
        var calendar = Calendar.current
        calendar.locale = Locale(identifier: locale)
        formatter.calendar = calendar
        formatter.unitsStyle = .short
        formatter.maximumUnitCount = 1
        formatter.allowedUnits = [.minute, .hour, .day]
        return formatter.string(from: max(60, now.timeIntervalSince(start))) ?? ""
    }
}

// Where the watch keeps the crew and the faces: the group it shares with its complication, or its own
// documents while it has none.
enum WatchFiles {
    static let group = "group.build.rerun.app.watch"
    private static let snapshotName = "crew.json"

    static var root: URL {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
            ?? FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }

    static var faces: URL {
        let url = root.appendingPathComponent("faces", isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    static func readSnapshot() -> WatchSnapshot? {
        guard let data = try? Data(contentsOf: root.appendingPathComponent(snapshotName)) else { return nil }
        return try? JSONDecoder().decode(WatchSnapshot.self, from: data)
    }

    static func writeSnapshot(_ data: Data) {
        try? data.write(to: root.appendingPathComponent(snapshotName), options: .atomic)
    }

    static func clear() {
        try? FileManager.default.removeItem(at: root.appendingPathComponent(snapshotName))
        try? FileManager.default.removeItem(at: faces)
    }

    static func saveFace(_ png: Data, named name: String) {
        do {
            try png.write(to: faces.appendingPathComponent((name as NSString).lastPathComponent), options: .atomic)
        } catch {
            NSLog("[watch] a face was not saved: \(error.localizedDescription)")
        }
    }

    static func face(named name: String) -> Image? {
        guard !name.isEmpty, let image = UIImage(contentsOfFile: faces.appendingPathComponent(name).path) else { return nil }
        return Image(uiImage: image)
    }

    static func hasFace(named name: String) -> Bool {
        FileManager.default.fileExists(atPath: faces.appendingPathComponent(name).path)
    }
}

// How the complication opens the watch app: on its first request, or on the list.
enum WatchDeepLink {
    static let scheme = "rerun-watch"
    static let complicationKind = "RerunCrew"

    static func url(ask: String?) -> URL? {
        var components = URLComponents()
        components.scheme = scheme
        components.host = ask == nil ? "home" : "ask"
        if let ask { components.path = "/\(ask)" }
        return components.url
    }

    static func ask(in url: URL) -> String? {
        guard url.scheme == scheme, url.host == "ask" else { return nil }
        let id = url.lastPathComponent
        return id.isEmpty || id == "/" ? nil : id
    }
}
