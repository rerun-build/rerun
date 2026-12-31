import type { Refusal } from '@/hooks/useErrorText'
import { desktopShell } from './client'

// A service's sign-in from the desktop app: Google and most providers refuse a web view, so it runs
// in the system browser, through the iOS app's chain. The hub mints a ticket for this window, the
// browser signs in and the callback parks the token, the app is handed back a claim through its URL
// scheme, and this page claims it with its own session.

export type DesktopServiceTarget = { agentId: string; key: string } | { agentId: string; server: string } | { vaultItemId: string }

export type DesktopServiceSignIn = { ok: true } | ({ ok: false; error: string } & Refusal)

// The provider's own screens can take a while (a password manager, a second factor), not forever.
const RETURN_TIMEOUT_MS = 10 * 60_000
// A copied link has its ticket's ten minutes to be pasted before those screens even open.
const LINK_RETURN_TIMEOUT_MS = 2 * RETURN_TIMEOUT_MS

// The sign-in page of a model provider (Claude, ChatGPT, Grok): in the desktop app, the system
// browser where the person is signed in, whatever they chose for links; a new tab elsewhere.
export function openSignInPage(url: string): void {
    const shell = desktopShell('links')
    if (shell) void shell.links.openExternal(url)
    else window.open(url, '_blank', 'noopener,noreferrer')
}

export type ReservedSignInPage = { open: (url: string) => void; release: () => void }

// Safari opens a tab only inside the click itself, not seconds later once the machine has made the
// link: the tab is opened blank on the click, then sent to the link when it comes.
export function reserveSignInPage(): ReservedSignInPage {
    if (desktopShell('links')) return { open: openSignInPage, release: () => {} }
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    return {
        open: (url) => {
            if (tab && !tab.closed) tab.location.href = url
            else openSignInPage(url)
        },
        release: () => tab?.close(),
    }
}

export function desktopServiceSignInAvailable(): boolean {
    return desktopShell('oauth') !== null
}

function routeOf(target: DesktopServiceTarget): string {
    if ('vaultItemId' in target) return `/api/vault/${encodeURIComponent(target.vaultItemId)}`
    const agent = `/api/v1/agents/${encodeURIComponent(target.agentId)}`
    return 'key' in target ? `${agent}/services/${encodeURIComponent(target.key)}` : `${agent}/mcp/${encodeURIComponent(target.server)}`
}

async function refusalOf(response: Response, fallback: string): Promise<{ error: string } & Refusal> {
    const body = (await response.json().catch(() => null)) as ({ message?: string } & Refusal) | null
    return { error: body?.error ?? body?.message ?? fallback, code: body?.code, params: body?.params }
}

// The row the ticket of a sign-in link names, which every claim of that sign-in starts with
// (`drawSignInClaim`). Empty when it cannot be read: every claim starts with that.
function signInIdOf(url: string): string {
    try {
        const [payload] = (new URL(url).searchParams.get('t') ?? '').split('.')
        const { jti } = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))) as { jti?: unknown }
        return typeof jti === 'string' ? jti : ''
    } catch {
        return ''
    }
}

type SignInLink = { ok: true; url: string } | Extract<DesktopServiceSignIn, { ok: false }>

export type DesktopSignInWait = {
    // A link that signs in once. Asked again it makes another, and this same wait ends with whichever
    // of them is used.
    link: () => Promise<SignInLink>
    // Null once cancelled.
    finished: Promise<DesktopServiceSignIn | null>
    cancel: () => void
}

// Several sign-ins can wait at once (a link copied for one account, then for another) and the shell
// tells every one of them about each return. A claim works once, so each wait takes only its own.
function waitForSignIn(target: DesktopServiceTarget, fallbackError: string, timeoutMs: number): DesktopSignInWait | null {
    const shell = desktopShell('oauth')
    if (!shell) return null
    const route = routeOf(target)
    const signInIds = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | undefined
    let settle: (result: DesktopServiceSignIn | null) => void = () => {}
    const finished = new Promise<DesktopServiceSignIn | null>((resolve) => {
        settle = resolve
    })

    const claim = async (value: string): Promise<DesktopServiceSignIn> => {
        const claimed = await fetch(`${route}/authorized`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ claim: value }) })
        return claimed.ok ? { ok: true } : { ok: false, ...(await refusalOf(claimed, fallbackError)) }
    }
    const stopListening = shell.oauth.onReturn((result) => {
        if (signInIds.size === 0) return
        if (result.status === 'error') return end({ ok: false, error: result.message || fallbackError })
        const value = result.claim
        if (!value) return end({ ok: true })
        if (![...signInIds].some((id) => value.startsWith(id))) return
        stop()
        claim(value).then(settle, () => settle({ ok: false, error: fallbackError }))
    })
    const stop = () => {
        clearTimeout(timer)
        stopListening()
    }
    const end = (result: DesktopServiceSignIn | null) => {
        stop()
        settle(result)
    }

    return {
        finished,
        cancel: () => end(null),
        link: async () => {
            try {
                const connect = await fetch(`${route}/connect`, { method: 'POST' })
                if (!connect.ok) return { ok: false, ...(await refusalOf(connect, fallbackError)) }
                const { url } = (await connect.json()) as { url: string }
                signInIds.add(signInIdOf(url))
                clearTimeout(timer)
                timer = setTimeout(() => end({ ok: false, error: fallbackError }), timeoutMs)
                return { ok: true, url }
            } catch {
                return { ok: false, error: fallbackError }
            }
        },
    }
}

// The attempt each target waits on in the default browser. Starting again replaces the one before,
// which opens no page of its own if its link was still on its way. An attempt outlives the page that
// started it, so leaving that page while the browser signs in still connects the account.
const browserSignIns = new Map<string, DesktopSignInWait>()

export async function signInThroughBrowser(target: DesktopServiceTarget, fallbackError: string): Promise<DesktopServiceSignIn> {
    const failed = { ok: false, error: fallbackError } as const
    const wait = waitForSignIn(target, fallbackError, RETURN_TIMEOUT_MS)
    if (!wait) return failed
    const route = routeOf(target)
    browserSignIns.get(route)?.cancel()
    browserSignIns.set(route, wait)
    const link = await wait.link()
    const replaced = browserSignIns.get(route) !== wait
    if (replaced || !link.ok) {
        wait.cancel()
        return replaced || link.ok ? failed : link
    }
    openSignInPage(link.url)
    return (await wait.finished) ?? failed
}

// The same sign-in, its link handed to the person instead of the default browser (RER-1936).
export function signInThroughLink(target: DesktopServiceTarget, fallbackError: string): DesktopSignInWait | null {
    return waitForSignIn(target, fallbackError, LINK_RETURN_TIMEOUT_MS)
}
