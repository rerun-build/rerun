import SwiftUI

struct WatchHome: View {
    let asks: [WatchAsk]
    let workers: [WatchWorker]
    let labels: WatchLabels
    let onOpen: (WatchAsk) -> Void
    let onChief: () -> Void

    private var chiefButton: some View {
        Button(action: onChief) {
            HStack(spacing: 8) {
                WatchChiefOrb(size: 30)
                Text(labels.askChief).font(.headline).lineLimit(2)
                Spacer(minLength: 0)
                Image(systemName: "mic.fill").foregroundStyle(WatchBrand.accent)
            }
        }
    }

    // The phone's « Needs you » on the wrist: the Chief of Staff on top, who waits, then who works.
    var body: some View {
        List {
            Section { chiefButton }
            Section(labels.needsYou) {
                if asks.isEmpty {
                    Text(labels.settled).foregroundStyle(.secondary)
                }
                ForEach(asks) { ask in
                    Button { onOpen(ask) } label: { AskRow(ask: ask) }
                }
            }
            if !workers.isEmpty {
                Section(labels.atWork) {
                    ForEach(workers) { WorkerRow(worker: $0) }
                }
            }
        }
        .navigationTitle(labels.appName)
    }
}
