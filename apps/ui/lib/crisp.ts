import { placeholderPhone, realEmail } from '@/lib/auth/placeholder-email'

type CrispCommand = [string, string, unknown[]?]

type CrispWindow = Window & { $crisp?: CrispCommand[] & { is?: unknown }; CRISP_TOKEN_ID?: string | null }

// Read by the widget's script on the next page load: the page reloaded to bring the chat back, open it.
// It holds the `set` commands that tell Crisp who writes, sent again before the chat opens.
export const SUPPORT_REOPEN_KEY = 'rerun:support-reopen'

// Crisp writes its unread count in front of the page's title and forgets it did at a session reset: the
// count comes off before each reset, or the next one is written in front of it (RER-2163).
export const CRISP_UNREAD_PREFIX = /^(?:💬\d+ - )+/

// Crisp has `$crisp.is` some 600 ms before its chat is on the page, and a reset takes the chat off it
// for a moment: a chat still missing after this long is lost.
const CHAT_REMOUNT_GRACE_MS = 2000

function crisp(): CrispCommand[] | undefined {
    return (window as CrispWindow).$crisp
}

// Crisp takes its chat off the page when a session reset falls while it cannot be reached, and no
// later reset puts it back: only a reload does (RER-1200). Before it loads, `$crisp` is a plain queue.
function chatLost() {
    return typeof (window as CrispWindow).$crisp?.is === 'function' && !document.querySelector('#crisp-chatbox')
}

// Crisp only knows the visitor by what it is told: without the email, the team reads an anonymous
// conversation it cannot match to an account nor answer once the tab is closed. An account born
// from a phone is told by its number: Crisp refuses its placeholder address and shows the visitor
// an "invalid email" alert.
function identityCommands(email: string | null | undefined, data: Record<string, string> = {}): CrispCommand[] {
    const commands: CrispCommand[] = []
    const address = realEmail(email)
    const phone = placeholderPhone(email)
    if (address) commands.push(['set', 'user:email', [address]])
    else if (phone) commands.push(['set', 'user:phone', [phone]])
    const entries = Object.entries(data)
    if (entries.length) commands.push(['set', 'session:data', [entries]])
    return commands
}

function identify(email: string | null | undefined, data: Record<string, string> = {}) {
    for (const command of identityCommands(email, data)) crisp()?.push(command)
}

function showChat(email: string | null | undefined) {
    identify(email)
    crisp()?.push(['do', 'chat:show'])
    crisp()?.push(['do', 'chat:open'])
}

export function openCrisp(email?: string | null) {
    if (!chatLost()) return showChat(email)
    setTimeout(() => {
        if (!chatLost()) return showChat(email)
        sessionStorage.setItem(SUPPORT_REOPEN_KEY, JSON.stringify(identityCommands(email)))
        window.location.reload()
    }, CHAT_REMOUNT_GRACE_MS)
}

// Sent rather than left in the composer: the team is told the moment they asked, whether or not
// they stay on the chat that opens.
export function sendToCrisp({ email, workspaceId, text }: { email: string | null | undefined; workspaceId: number | string | null | undefined; text: string }) {
    identify(email, workspaceId != null ? { workspace_id: String(workspaceId), source: 'foreman' } : { source: 'foreman' })
    crisp()?.push(['do', 'message:send', ['text', text]])
    openCrisp()
}

export function resetCrispSession() {
    document.title = document.title.replace(CRISP_UNREAD_PREFIX, '')
    crisp()?.push(['do', 'session:reset'])
}

// At a sign-out or a switch of account. The widget stays loaded in the tab, and without this the next
// account to sign in on this browser would read the conversation of the one that left.
export function resetCrisp() {
    const target = window as CrispWindow
    if (!target.$crisp) return
    target.CRISP_TOKEN_ID = null
    resetCrispSession()
}
