import SwiftUI

// The watch's twin of the app's GlassStatus: the brand's tone in glass around its symbol, never a bare check.
struct WatchStatus: View {
    let symbol: String
    let size: CGFloat

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: size * 0.42, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .glassEffect(.regular.tint(WatchBrand.indigo), in: Circle())
    }
}

struct AskRow: View {
    let ask: WatchAsk

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            WatchFace(image: ask.face, tint: ask.tint, size: 30, chief: ask.chief)
            VStack(alignment: .leading, spacing: 1) {
                HStack {
                    Text(ask.agent).font(.headline).lineLimit(1)
                    Spacer(minLength: 0)
                    Text(ask.since).font(.caption2).foregroundStyle(.secondary)
                }
                Text(ask.request).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
            }
        }
        .padding(.vertical, 2)
    }
}

struct WorkerRow: View {
    let worker: WatchWorker

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            WatchFace(image: worker.face, tint: worker.tint, size: 22, chief: worker.chief)
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text(worker.agent).font(.footnote.weight(.semibold)).lineLimit(1)
                    Spacer(minLength: 0)
                    Text(worker.minutes).font(.caption2.monospacedDigit()).foregroundStyle(WatchBrand.accent)
                }
                Text(worker.line).font(.caption2).foregroundStyle(.secondary).lineLimit(2)
            }
        }
    }
}

struct DecisionButtons: View {
    let kind: WatchAskKind
    let labels: WatchLabels
    // While an answer is on its way: one answer per request.
    let held: Bool
    let onAnswer: (WatchAnswer) -> Void

    var body: some View {
        VStack(spacing: 6) {
            switch kind {
            case .approval:
                HStack(spacing: 6) {
                    Button(labels.decline, role: .destructive) { onAnswer(.deny) }
                        .buttonStyle(.bordered)
                    Button(labels.approve) { onAnswer(.approve) }
                        .buttonStyle(.borderedProminent)
                        .tint(WatchBrand.indigo)
                }
                .font(.footnote.weight(.semibold))
            case .question(let options):
                ForEach(options, id: \.self) { option in
                    Button { onAnswer(.choose(option)) } label: {
                        Text(option).frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }
            case .reply:
                EmptyView()
            case .open:
                Text(labels.openOnPhone).font(.footnote).foregroundStyle(.secondary)
            }
            if kind != .open {
                // Dictation first, the system's own: the scribble and the keyboard stay one tap away.
                TextFieldLink(prompt: Text(labels.reply)) {
                    Label(labels.reply, systemImage: "mic.fill").frame(maxWidth: .infinity)
                } onSubmit: { text in
                    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !trimmed.isEmpty { onAnswer(.reply(trimmed)) }
                }
                .buttonStyle(.bordered)
                .tint(kind == .reply ? WatchBrand.accent : nil)
            }
        }
        .frame(maxWidth: .infinity)
        .disabled(held)
        .opacity(held ? 0.5 : 1)
    }
}
