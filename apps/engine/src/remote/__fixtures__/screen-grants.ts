// The yes a person gave a coworker on a screen, as the tests of the screen tools set it. Each test file
// stands it in for `remote/access.js` (`vi.mock(..., () => import('./screen-grants.js'))`): it imports
// nothing of the engine, so the mock resolves while the engine is still loading.

type Grant = { card: string; window: { app: string; title: string | null }; windowId: string | null; approvedAt: number | null }

export const granted = { screen: null as Grant | null, kept: new Map<string, Grant>() }

export const commandGranted = async () => false
export const screenGranted = async (_ctx: unknown, computer: string) => granted.kept.get(computer) ?? granted.screen
export const keptScreenGrant = (_ctx: unknown, computer: string) => granted.kept.get(computer) ?? null
export const takeUpKeptScreen = (_ctx: unknown, computer: string, grant: Grant) => void granted.kept.set(computer, grant)

let card = 0

export const grant = (window: { app: string; title: string | null } = { app: 'Google Chrome', title: 'ChatGPT' }, windowId: string | null = null) => {
    granted.screen = { card: `card-${++card}`, window, windowId, approvedAt: Date.now() }
}
