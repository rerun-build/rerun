import SwiftUI

struct AskScreen: View {
    let ask: WatchAsk
    let labels: WatchLabels
    let state: WatchAnswerState?
    let onAnswer: (WatchAnswer) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    WatchFace(image: ask.face, tint: ask.tint, size: 34, chief: ask.chief)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(ask.agent).font(.headline)
                        Text(ask.conversation).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                Text(ask.request).font(.body).fixedSize(horizontal: false, vertical: true)
                DecisionButtons(kind: ask.kind, labels: labels, held: state == .sending, onAnswer: onAnswer).padding(.top, 4)
                if case .failed(let reason) = state {
                    Text(reason).font(.footnote).foregroundStyle(.red)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .navigationTitle(ask.since)
    }
}

struct ReceiptScreen: View {
    let answer: String
    let agent: String

    var body: some View {
        VStack(spacing: 8) {
            WatchStatus(symbol: "checkmark", size: 56)
            Text(answer).font(.title3.weight(.semibold))
            Text(agent).font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct ChiefScreen: View {
    // Nil before anything was said to it from the watch.
    let exchange: WatchExchange?
    let failure: String?
    let sending: Bool
    let labels: WatchLabels
    let onSay: (String) -> Void

    var body: some View {
        ScrollView {
            if let exchange {
                VStack(alignment: .leading, spacing: 8) {
                    Text(exchange.said)
                        .font(.footnote)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 6)
                        .background(WatchBrand.indigo, in: RoundedRectangle(cornerRadius: 14))
                        .frame(maxWidth: .infinity, alignment: .trailing)
                    HStack(alignment: .top, spacing: 6) {
                        WatchChiefOrb(size: 22)
                        if let failure {
                            Text(failure).font(.footnote).foregroundStyle(.red)
                        } else if let reply = exchange.reply {
                            Text(reply).font(.footnote).fixedSize(horizontal: false, vertical: true)
                        } else {
                            Text(labels.thinking).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                }
            } else {
                WatchChiefOrb(size: 44)
                    .frame(maxWidth: .infinity)
                    .padding(.top, 12)
            }
        }
        .navigationTitle(labels.chiefName)
        .toolbar {
            ToolbarItem(placement: .bottomBar) {
                TextFieldLink(prompt: Text(labels.askChief)) {
                    Label(labels.reply, systemImage: "mic.fill")
                } onSubmit: { text in
                    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !trimmed.isEmpty { onSay(trimmed) }
                }
                .buttonStyle(.borderedProminent)
                .tint(WatchBrand.indigo)
                .disabled(sending)
            }
        }
    }
}
