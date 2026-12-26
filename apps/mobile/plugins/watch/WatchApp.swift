import SwiftUI

@main
struct RerunWatchApp: App {
    init() {
        WatchLink.shared.activate()
        WatchNotifications.shared.activate()
    }

    var body: some Scene {
        WindowGroup {
            WatchRoot(store: WatchStore.shared)
                .onOpenURL { url in
                    if let ask = WatchDeepLink.ask(in: url) { WatchStore.shared.open(ask) }
                }
        }
    }
}

struct WatchRoot: View {
    @Bindable var store: WatchStore

    var body: some View {
        NavigationStack(path: $store.path) {
            Group {
                if let snapshot = store.snapshot {
                    TimelineView(.everyMinute) { context in
                        WatchHome(
                            asks: store.asks(at: context.date),
                            workers: store.workers(at: context.date),
                            labels: snapshot.labels,
                            onOpen: { store.path.append(.ask($0.id)) },
                            onChief: { store.path.append(.chief) }
                        )
                    }
                } else {
                    // Nothing came from the phone yet, and the watch has no words of its own to say so.
                    ProgressView().tint(WatchBrand.accent)
                }
            }
            .navigationDestination(for: WatchRoute.self) { route in
                switch route {
                case .ask(let id): AskFlow(store: store, id: id)
                case .chief:
                    if let labels = store.snapshot?.labels {
                        ChiefScreen(exchange: store.chiefExchange, failure: store.chiefSaid?.failure, sending: store.chiefSaid?.sending == true, labels: labels, onSay: store.say)
                    }
                }
            }
        }
    }
}

// Long enough to read the receipt, short enough that the request is gone before the next look: the phone's.
private let receiptSeconds = 1.4

// One request, from its buttons to its receipt. A request answered elsewhere meanwhile leaves the screen.
struct AskFlow: View {
    let store: WatchStore
    let id: String
    @State private var shown: WatchAsk?

    var body: some View {
        let current = store.ask(id, at: .now)
        let state = (shown ?? current).flatMap { store.answers[$0.key] }
        Group {
            if case .sent(let receipt) = state, let ask = shown {
                ReceiptScreen(answer: receipt, agent: ask.agent)
                    .task {
                        try? await Task.sleep(for: .seconds(receiptSeconds))
                        store.settle(ask.key, of: id)
                    }
            } else if let ask = current ?? shown, let labels = store.snapshot?.labels {
                AskScreen(ask: ask, labels: labels, state: state) { answer in
                    shown = ask
                    store.answer(ask, with: answer)
                }
            }
        }
        .onAppear { shown = store.ask(id, at: .now) }
        .onChange(of: store.ask(id, at: .now) == nil) { _, gone in
            if gone && state == nil { store.path.removeAll { $0 == .ask(id) } }
        }
    }
}
