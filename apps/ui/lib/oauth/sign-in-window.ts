import { isBrandIconSrc, SERVICE_CATEGORIES } from '@rerun/contracts'

// The window an app is connected in: the app opens it, the provider takes it over, and the callback
// brings it back. What it shows travels in its own sessionStorage, which survives the provider's pages
// and which no link can fill: an address only ever names the app being connected.
const SIGN_IN_WINDOW_PATH = '/app-sign-in'
const SIGN_IN_SERVICE_KEY = 'rerun-sign-in-service'
export const SIGN_IN_OUTCOME_KEY = 'rerun-sign-in-outcome'

export type SignInService = { name: string; icon: string | null; category?: string }

export type SettledSignIn = { state: 'connected'; account?: string | null } | { state: 'failed'; reason: string }

const SETTLED_STATES = ['connected', 'failed'] as const satisfies readonly SettledSignIn['state'][]
export type SettledState = (typeof SETTLED_STATES)[number]

const MAX_NAME_LENGTH = 120

export function signInWaitingPath({ name, icon, category }: SignInService): string {
    const params = new URLSearchParams({ name })
    if (icon) params.set('icon', icon)
    if (category) params.set('category', category)
    return `${SIGN_IN_WINDOW_PATH}?${params}`
}

export const signInSettledPath = (state: SettledState): string => `${SIGN_IN_WINDOW_PATH}?${new URLSearchParams({ result: state })}`

type Search = Record<string, string | string[] | undefined>

const text = (value: string | string[] | undefined): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

export function readSignInSearch(search: Search): { service: SignInService | null; settled: SettledState | null } {
    const settled = SETTLED_STATES.find(state => state === text(search.result)) ?? null
    const name = text(search.name)?.slice(0, MAX_NAME_LENGTH)
    if (!name) return { service: null, settled }
    const icon = text(search.icon)
    return { service: { name, icon: isBrandIconSrc(icon) ? icon : null, category: SERVICE_CATEGORIES.find(category => category === text(search.category)) }, settled }
}

export function rememberSignInService(storage: Storage, { name, icon, category }: SignInService): void {
    storage.setItem(SIGN_IN_SERVICE_KEY, JSON.stringify({ name, icon, category }))
    storage.removeItem(SIGN_IN_OUTCOME_KEY)
}

// Null when the window was not opened by the app (a stale link in another tab) or keeps no storage.
function stored<T>(key: string): T | null {
    try {
        return JSON.parse(window.sessionStorage.getItem(key) ?? 'null') as T | null
    } catch {
        return null
    }
}

export const storedSignInService = (): SignInService | null => stored<SignInService>(SIGN_IN_SERVICE_KEY)

export const keepsSignInOutcome = (): boolean => stored(SIGN_IN_OUTCOME_KEY) !== null

export function storedSignInOutcome(settled: SettledState): SettledSignIn {
    const outcome = stored<SettledSignIn>(SIGN_IN_OUTCOME_KEY)
    if (outcome?.state === settled) return outcome
    return settled === 'connected' ? { state: 'connected' } : { state: 'failed', reason: '' }
}
