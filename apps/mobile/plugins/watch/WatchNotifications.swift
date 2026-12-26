import UserNotifications

// The phone's notifications reach the watch app once it is installed: it opens a request straight away
// on a tap, and gives the push's buttons (src/notifications/categories.ts) the phone's words, their
// answers leaving through the phone like the watch's own.
final class WatchNotifications: NSObject, UNUserNotificationCenterDelegate {
    static let shared = WatchNotifications()

    private static let approval = "rerun.approval"
    private static let question = "rerun.question"
    private static let reply = "rerun.reply"

    private var registered: WatchLabels?

    func activate() {
        UNUserNotificationCenter.current().delegate = self
    }

    func register(_ labels: WatchLabels) {
        guard labels != registered else { return }
        registered = labels
        let inPlace: UNNotificationActionOptions = [.authenticationRequired]
        let answer = UNTextInputNotificationAction(identifier: "reply", title: labels.reply, options: inPlace)
        UNUserNotificationCenter.current().setNotificationCategories([
            UNNotificationCategory(
                identifier: Self.approval,
                actions: [
                    UNNotificationAction(identifier: "approve", title: labels.approve, options: inPlace),
                    UNNotificationAction(identifier: "deny", title: labels.decline, options: inPlace.union(.destructive)),
                ],
                intentIdentifiers: []
            ),
            UNNotificationCategory(identifier: Self.question, actions: [answer], intentIdentifiers: []),
            UNNotificationCategory(identifier: Self.reply, actions: [answer], intentIdentifiers: []),
        ])
    }

    // Expo carries a push's data under `body`.
    private func dataOf(_ notification: UNNotification) -> [AnyHashable: Any] {
        let info = notification.request.content.userInfo
        return info["body"] as? [AnyHashable: Any] ?? info
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        defer { completionHandler() }
        let data = dataOf(response.notification)
        guard let sessionId = data["conversationId"] as? String else { return }
        let toolCallId = data["toolCallId"] as? String
        // The phone answers in the push's workspace, which may not be the one it shows.
        let workspaceId = (data["workspaceId"] as? NSNumber)?.intValue
        let answer: WatchAnswer?
        switch response.actionIdentifier {
        case "approve": answer = .approve
        case "deny": answer = .deny
        case "reply":
            let text = (response as? UNTextInputNotificationResponse)?.userText.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            answer = text.isEmpty ? nil : .reply(text)
        case UNNotificationDefaultActionIdentifier:
            Task { @MainActor in WatchStore.shared.open(sessionId) }
            return
        default:
            return
        }
        if let answer { WatchLink.shared.send(answer.request(sessionId: sessionId, toolCallId: toolCallId, workspaceId: workspaceId)) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .list, .sound])
    }
}
