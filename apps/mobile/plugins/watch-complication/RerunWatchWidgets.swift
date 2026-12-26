import SwiftUI
import WidgetKit

// The complication of the watch face, drawn from the crew the watch app keeps in their shared group
// (WatchShared.swift): who waits first and how many others, or how many are at work. A tap opens that request.

struct CrewEntry: TimelineEntry {
    let date: Date
    let snapshot: WatchSnapshot?
}

struct CrewProvider: TimelineProvider {
    func placeholder(in context: Context) -> CrewEntry {
        CrewEntry(date: .now, snapshot: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (CrewEntry) -> Void) {
        completion(CrewEntry(date: .now, snapshot: WatchFiles.readSnapshot()))
    }

    // The watch app reloads it with every crew the phone sends.
    func getTimeline(in context: Context, completion: @escaping (Timeline<CrewEntry>) -> Void) {
        completion(Timeline(entries: [CrewEntry(date: .now, snapshot: WatchFiles.readSnapshot())], policy: .never))
    }
}

struct CrewComplication: View {
    @Environment(\.widgetFamily) private var family
    let entry: CrewEntry

    private var first: WatchSnapshot.Ask? { entry.snapshot?.asks.first }
    private var headline: String { entry.snapshot?.complication.headline ?? "Rerun" }
    private var others: String { entry.snapshot?.complication.others ?? "" }

    var body: some View {
        content
            .widgetURL(WatchDeepLink.url(ask: first?.id))
            .containerBackground(for: .widget) { Color.clear }
    }

    @ViewBuilder
    private var content: some View {
        switch family {
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                if let first {
                    WatchFace(image: WatchFiles.face(named: first.face), tint: Color(hex: first.tint), size: 34, chief: first.chief)
                } else {
                    WatchChiefOrb(size: 34)
                }
            }
            .widgetAccentable()
        case .accessoryInline:
            Text(first.map { "\($0.agent) · \($0.request)" } ?? headline)
        default:
            HStack(spacing: 6) {
                if let first {
                    WatchFace(image: WatchFiles.face(named: first.face), tint: Color(hex: first.tint), size: 26, chief: first.chief)
                }
                VStack(alignment: .leading, spacing: 0) {
                    Text(first?.agent ?? headline).font(.headline).lineLimit(1)
                    if let first { Text(first.request).font(.caption2).lineLimit(1) }
                    if !others.isEmpty { Text(others).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
                }
                Spacer(minLength: 0)
            }
        }
    }
}

@main
struct RerunWatchWidgets: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: WatchDeepLink.complicationKind, provider: CrewProvider()) { entry in
            CrewComplication(entry: entry)
        }
        .configurationDisplayName(WatchFiles.readSnapshot()?.labels.appName ?? "Rerun")
        .supportedFamilies([.accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}
