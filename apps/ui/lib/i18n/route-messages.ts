// Which namespaces of the app's language pack each part of the app sends to the browser. next-intl
// replaces the messages of an outer provider with those of an inner one, never merges them: the root
// layout sends what its own chrome reads (the consent banner, the toasts, the error pages), and each
// segment sends everything its pages read. `route-messages.test.ts` walks the imports of each segment
// and fails on a namespace its set leaves out.

// A toast is drawn by the root's <Toaster>, whatever page raised it (`lib/i18n/toast-text.tsx`).
const TOAST_KEYS = ['billing.startPlan', 'builder.boardToasts', 'errors'] as const

export const ROOT_MESSAGES = ['common', 'desktopShell', 'errors', 'layout', 'published', 'templates', 'ui', ...TOAST_KEYS] as const

// The pictures of an agency's console in the white label showcase: its branches only, the console's
// namespace being by far the largest.
const AGENCY_SHOWCASE_KEYS = ['notifications.inbox.peek', 'organization.alerts', 'organization.client.menu', 'organization.credit', 'organization.crew', 'organization.danger', 'organization.held', 'organization.preview', 'organization.start.summary', 'organization.status', 'organization.workspaces'] as const

// The sign-in pages, with the showcase panels beside the form.
const SIGN_IN_MESSAGES = ['agent', 'apps', 'auth', 'billing', 'builder', 'chat', 'chatErrors.limits.titles', 'common', 'computers', 'connections', 'coworkerShare', 'desktop.teach', 'desktopShell', 'dialogs', 'errors', 'files', 'layout', 'managed', 'onboarding', 'published', 'services', 'subRuns', 'templates', 'tools', 'ui', 'vault.usagePrice', 'workspace', 'workspaceView', ...AGENCY_SHOWCASE_KEYS] as const

export const ROUTE_MESSAGES = {
    // Every namespace of the app: the board, the console, the windows of the desktop app.
    app: 'all',
    signIn: SIGN_IN_MESSAGES,
    // A published page, its gate and its sign-in, opened by anyone.
    published: ['publicPages', 'published'],
    rewind: ['rewind'],
    coworkerShare: ['coworkerShare'],
    desktopView: ['desktop'],
    // A terminal in the mobile app's web view.
    terminalView: ['computers.terminal', 'errors'],
    diagramEmbed: ['brain.editor.diagram'],
    // The window an app is connected in, before and after the provider's page.
    appSignIn: ['services.signInPopup'],
    hostUnavailable: ['managed'],
    // Where a Teams admin lands from the link they were sent, without an account here.
    teamsConnect: ['auth.teamsConnect'],
    // An organization's help center, opened by anyone.
    helpCenter: ['publicPages', 'brain.editor.diagram'],
    // An organization's changelog, opened by anyone.
    changelog: ['publicPages', 'changelog', 'brain.editor.diagram'],
} as const satisfies Record<string, 'all' | readonly string[]>

export type MessagesRoute = keyof typeof ROUTE_MESSAGES

type MessageTree = Record<string, unknown>

// `namespace` or `namespace.branch`: only that part of the tree goes.
export function pickMessageBranches(messages: MessageTree, paths: readonly string[]): MessageTree {
    const picked: MessageTree = {}
    for (const path of paths) {
        const [namespace, ...branch] = path.split('.')
        const source = messages[namespace]
        if (source === undefined) continue
        if (branch.length === 0) {
            picked[namespace] = source
            continue
        }
        let from: unknown = source
        let to = (picked[namespace] ??= {}) as MessageTree
        for (const [index, key] of branch.entries()) {
            from = (from as MessageTree | undefined)?.[key]
            if (from === undefined) break
            if (index === branch.length - 1) to[key] = from
            else to = (to[key] ??= {}) as MessageTree
        }
    }
    return picked
}

// The UI kit reads its own namespace through its own provider (`UiLocaleProvider`), never next-intl.
export function messagesFor(messages: MessageTree, route: MessagesRoute): MessageTree {
    const set = ROUTE_MESSAGES[route]
    if (set === 'all') return Object.fromEntries(Object.entries(messages).filter(([namespace]) => namespace !== 'kit'))
    return pickMessageBranches(messages, set)
}
