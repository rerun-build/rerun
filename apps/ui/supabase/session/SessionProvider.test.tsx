// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type AuthEvent = 'INITIAL_SESSION' | 'SIGNED_IN' | 'SIGNED_OUT' | 'TOKEN_REFRESHED'
type Read = { table: string; filters: unknown }

const mocks = vi.hoisted(() => ({
    onAuth: null as null | ((event: AuthEvent, session: { user: { id: string; email?: string } } | null) => void),
    reads: [] as Read[],
    pending: [] as Array<() => void>,
    rows: {} as Record<string, unknown>,
    urlWorkspace: null as number | null,
    tabWorkspace: null as number | null,
    subscriptions: {} as Record<string, { onDelete?: (row: { user_id: string; workspace_id: number }) => void; onResync?: () => void }>,
    signOut: vi.fn<(options?: { scope: string }) => Promise<void>>(async () => {}),
    resetCrisp: vi.fn(),
    experimentArms: {} as Record<string, string>,
    register: vi.fn(),
    setPersonProperties: vi.fn(),
    track: vi.fn(),
    cookies: new Map<string, string>(),
}))

// Every read waits until the test lets it through: what the provider shows before that came from
// somewhere else than a read.
function heldRead(table: string, filters: unknown, many = false) {
    mocks.reads.push({ table, filters })
    const row = mocks.rows[table] ?? null
    return new Promise(resolve => mocks.pending.push(() => resolve({ data: many ? (row ? [row] : []) : row, error: null })))
}

vi.mock('@/supabase/client', () => ({
    createClient: () => ({
        auth: {
            onAuthStateChange: (callback: typeof mocks.onAuth) => {
                mocks.onAuth = callback
                return { data: { subscription: { unsubscribe: () => {} } } }
            },
            signOut: mocks.signOut,
        },
    }),
}))
vi.mock('../supabase-helpers', () => ({
    selectSingle: (_client: unknown, table: string, _columns: unknown, filters: unknown) => heldRead(table, filters),
    selectMaybeSingle: (_client: unknown, table: string, _columns: unknown, filters: unknown) => heldRead(table, filters),
    selectMaybeSingleWithJoins: (_client: unknown, table: string, _columns: unknown, _joins: unknown, filters: unknown) => heldRead(table, filters),
    selectManyWithJoins: (_client: unknown, table: string, _columns: unknown, _joins: unknown, filters: unknown) => heldRead(table, filters, true),
}))
vi.mock('@/lib/workspace/tab-workspace', () => ({
    installWorkspaceHeader: () => {},
    readUrlWorkspace: () => mocks.urlWorkspace,
    readTabWorkspace: () => mocks.tabWorkspace,
    pinTabWorkspace: (id: number) => {
        mocks.tabWorkspace = id
    },
    clearTabWorkspace: () => {
        mocks.tabWorkspace = null
    },
    rememberHostWorkspace: () => {},
    forgetHostWorkspace: () => {},
    readLastHostWorkspace: () => null,
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }))
vi.mock('@/supabase/useRealtimeSubscription', () => ({
    useRealtimeSubscription: (table: string, options: (typeof mocks.subscriptions)[string]) => {
        mocks.subscriptions[table] = options
    },
}))
vi.mock('@/hooks/usePresenceHeartbeat', () => ({ usePresenceHeartbeat: () => {} }))
vi.mock('@/hooks/useSessionReplay', () => ({ useSessionReplay: () => {} }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: { getState: () => ({ reset: () => {} }) } }))
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: { getState: () => ({ reset: () => {} }) } }))
vi.mock('@/lib/workspace/workspace-switch', () => ({ enterActiveWorkspace: () => {}, isWorkspaceSwitchInFlight: () => false }))
vi.mock('posthog-js', () => ({ default: { register: mocks.register, unregister: () => {}, reset: () => {}, resetGroups: () => {}, setPersonProperties: mocks.setPersonProperties } }))
vi.mock('@rerun/analytics/client', () => ({ track: mocks.track, readAttribution: () => ({ first: { utm_source: 'youtube' }, last: { utm_source: 'google' } }), getCookie: (name: string) => mocks.cookies.get(name), identifyPerson: () => {}, joinWorkspaceGroup: () => {}, setSharedCookie: (name: string, value: string) => mocks.cookies.set(name, value), deleteSharedCookie: (name: string) => mocks.cookies.delete(name) }))
vi.mock('@rerun/analytics/experiments', () => ({ experimentProperties: (arms: Record<string, string>) => Object.fromEntries(Object.entries(arms).map(([key, value]) => [`ab_${key}`, value])), readExperimentCookie: () => mocks.experimentArms, STALE_EXPERIMENT_PROPERTIES: [], writeExperimentVariants: () => {} }))
vi.mock('@rerun/cloud/billing', () => ({ isSubscriptionEntitled: () => false, TRIAL_CARD_PROPERTY: 'trial', trialArm: () => null }))
vi.mock('@/lib/crisp', () => ({ resetCrisp: mocks.resetCrisp }))
vi.mock('@rerun/cloud/phone', () => ({ PHONE_STATUS_COLUMNS: ['user_id'], phoneStatusOf: () => 'verified' }))

const { SessionProvider, useSession } = await import('./SessionProvider')

const USER = { id: 'u1', created_at: '2026-01-01T00:00:00Z', workspace_id: 7, email_notification_prefs: null, signed_up_at: '2026-01-01T00:00:00Z', locale: null }
const WORKSPACE = { id: 7, name: 'Acme', onboarded_at: '2026-01-02T00:00:00Z' }
const INITIAL = { user: USER, workspace: WORKSPACE, role: 'admin', boxScope: 'all' } as never

let root: Root
let seen: ReturnType<typeof useSession>

function Probe({ onRender }: { onRender: (session: ReturnType<typeof useSession>) => void }) {
    onRender(useSession())
    return null
}

async function mount(initial: unknown) {
    await act(async () => root.render(createElement(SessionProvider, { initial: initial as never }, createElement(Probe, { onRender: session => (seen = session) }))))
}

async function authEvent(event: AuthEvent, userId: string | null) {
    await act(async () => mocks.onAuth?.(event, userId ? { user: { id: userId } } : null))
}

async function releaseReads() {
    while (mocks.pending.length) {
        const pending = mocks.pending.splice(0)
        await act(async () => {
            for (const release of pending) release()
        })
    }
}

const readTables = () => mocks.reads.map(read => read.table)

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    mocks.onAuth = null
    mocks.reads = []
    mocks.pending = []
    mocks.rows = { users: USER, workspaces: WORKSPACE, workspace_members: { role: 'member', box_scope: 'assigned', workspace_id: 7, workspace: WORKSPACE } }
    mocks.urlWorkspace = null
    mocks.tabWorkspace = null
    mocks.resetCrisp.mockClear()
    mocks.experimentArms = {}
    mocks.register.mockClear()
    mocks.setPersonProperties.mockClear()
    mocks.track.mockClear()
    mocks.cookies.clear()
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
})

describe('SessionProvider with the session the server read', () => {
    it('renders like before until the browser knows its account: the HTML of the server stays the same', async () => {
        await mount(INITIAL)
        expect(seen.user).toBeNull()
        expect(seen.loading).toBe(true)
    })

    it('shows the user, the workspace and the role as soon as the session is known, without waiting for a read', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        expect(mocks.pending.length).toBeGreaterThan(0)
        expect(seen.user?.id).toBe('u1')
        expect(seen.workspace?.id).toBe(7)
        expect(seen.role).toBe('admin')
        expect(seen.boxScope).toBe('all')
        expect(seen.loading).toBe(false)
    })

    it('trusts them: the user, the workspace and the role are not read again', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        await releaseReads()
        expect(readTables()).not.toContain('users')
        expect(readTables()).not.toContain('workspaces')
        // The list of the account's workspaces, with their rows, in one read.
        expect(readTables().filter(table => table === 'workspace_members')).toHaveLength(1)
        expect(seen.workspaces.map(workspace => workspace.id)).toEqual([7])
        expect(seen.role).toBe('admin')
        expect(seen.loading).toBe(false)
    })

    it('reads the role again when the membership channel catches up after a drop', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        await releaseReads()
        await act(async () => mocks.subscriptions.workspace_members.onResync?.())
        await releaseReads()
        expect(seen.role).toBe('member')
        expect(seen.boxScope).toBe('assigned')
    })

    it('ignores it in a tab pinned to another workspace', async () => {
        mocks.tabWorkspace = 9
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        expect(seen.user).toBeNull()
        expect(seen.loading).toBe(true)
    })

    it('ignores it when the address names a workspace', async () => {
        mocks.urlWorkspace = 7
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        expect(seen.user).toBeNull()
        expect(seen.loading).toBe(true)
    })

    it('ignores it when the browser holds another account', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u2')
        expect(seen.user).toBeNull()
        expect(seen.loading).toBe(true)
    })

    it('is used once: signing in again later goes through the reads', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', null)
        await authEvent('SIGNED_IN', 'u1')
        expect(seen.user).toBeNull()
        await releaseReads()
        expect(seen.user?.id).toBe('u1')
    })
})

describe('SessionProvider without it', () => {
    it('reads the users row once, as before', async () => {
        await mount(null)
        await authEvent('INITIAL_SESSION', 'u1')
        expect(seen.user).toBeNull()
        await releaseReads()
        expect(readTables().filter(table => table === 'users')).toHaveLength(1)
        expect(mocks.reads.find(read => read.table === 'users')?.filters).toEqual({ id: 'u1' })
        expect(seen.user?.id).toBe('u1')
        expect(seen.workspace?.id).toBe(7)
        expect(seen.loading).toBe(false)
    })

    it('reads nothing for a visitor without a session', async () => {
        await mount(null)
        await authEvent('INITIAL_SESSION', null)
        expect(readTables()).toEqual([])
        expect(seen.user).toBeNull()
    })
})

describe('SessionProvider signing out', () => {
    it('closes the session of this browser only', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        await act(async () => seen.signOut())
        expect(mocks.signOut).toHaveBeenCalledExactlyOnceWith({ scope: 'local' })
    })
})

// Realtime sends the DELETE of every workspace's memberships to every tab (RER-796).
describe('SessionProvider and a membership that goes', () => {
    async function signedIn() {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        await releaseReads()
        mocks.reads = []
    }

    it('reads nothing when it is the membership of someone else', async () => {
        await signedIn()
        await act(async () => mocks.subscriptions.workspace_members.onDelete?.({ user_id: 'someone-else', workspace_id: 42 }))
        expect(mocks.reads).toEqual([])
    })

    it('reads its workspaces again when it is its own', async () => {
        await signedIn()
        await act(async () => mocks.subscriptions.workspace_members.onDelete?.({ user_id: 'u1', workspace_id: 7 }))
        expect(readTables()).toContain('workspace_members')
    })
})

// The support chat stays loaded in the tab: whoever signs in next on this browser must not read the
// conversation of the account that left.
describe('SessionProvider and the support chat', () => {
    it('empties it when the account signs out', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        await authEvent('SIGNED_OUT', null)
        expect(mocks.resetCrisp).toHaveBeenCalledOnce()
    })

    it('empties it when another account signs in in its place', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        await authEvent('SIGNED_IN', 'u2')
        expect(mocks.resetCrisp).toHaveBeenCalledOnce()
    })

    it('keeps it for the same account, and on a first sign-in', async () => {
        await mount(null)
        await authEvent('INITIAL_SESSION', null)
        await authEvent('SIGNED_IN', 'u1')
        await authEvent('TOKEN_REFRESHED', 'u1')
        await authEvent('SIGNED_IN', 'u1')
        expect(mocks.resetCrisp).not.toHaveBeenCalled()
    })
})

describe('SessionProvider and the landing test', () => {
    it('tags the events and the person with the arm the landing drew, so a trial started on the server is split by it', async () => {
        mocks.experimentArms = { hero_scene1: 'board' }
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        expect(mocks.register).toHaveBeenCalledWith({ ab_hero_scene1: 'board' })
        expect(mocks.setPersonProperties).toHaveBeenCalledWith(undefined, { ab_hero_scene1: 'board' })
    })

    it('sets nothing for a visitor the landing never enrolled', async () => {
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        expect(mocks.setPersonProperties).not.toHaveBeenCalled()
    })
})

describe('SessionProvider and an account being born', () => {
    const born = () => mocks.track.mock.calls.filter(([event]) => event === 'account_created')
    const fbq = vi.fn()
    const affiliateSignup = vi.fn()

    beforeEach(() => {
        fbq.mockClear()
        affiliateSignup.mockClear()
        window.fbq = fbq
        window.Affonso = { signup: affiliateSignup }
    })

    afterEach(() => {
        delete window.fbq
        delete window.Affonso
    })

    const signedUp = (at: Date) => ({ user: { ...USER, signed_up_at: at.toISOString() }, workspace: WORKSPACE, role: 'admin', boxScope: 'all' })

    it('reports it once, with the campaign that brought it', async () => {
        mocks.cookies.set('rr_signup_intent', 'email')
        await mount(signedUp(new Date()))
        await authEvent('INITIAL_SESSION', 'u1')
        await authEvent('TOKEN_REFRESHED', 'u1')
        expect(born()).toEqual([['account_created', { method: 'email', last_utm_source: 'google' }, { setOnce: { initial_utm_source: 'youtube' }, set: { last_utm_source: 'google' } }]])
        expect(affiliateSignup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ externalUserId: 'u1' }))
        expect(fbq).toHaveBeenCalledExactlyOnceWith('track', 'CompleteRegistration', expect.anything(), { eventID: 'reg_u1' })
        expect(mocks.cookies.has('rr_signup_at')).toBe(true)
        expect(mocks.cookies.has('rr_signup_intent')).toBe(false)
    })

    it('reports nothing for an account that only signs in', async () => {
        await mount(signedUp(new Date()))
        await authEvent('INITIAL_SESSION', 'u1')
        expect(born()).toEqual([])
    })

    it('forgets the intent of an account born long ago', async () => {
        mocks.cookies.set('rr_signup_intent', 'email')
        await mount(INITIAL)
        await authEvent('INITIAL_SESSION', 'u1')
        expect(born()).toEqual([])
        expect(mocks.cookies.has('rr_signup_intent')).toBe(false)
    })
})
