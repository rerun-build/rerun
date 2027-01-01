import { act, render, waitFor } from '@testing-library/react-native'
import type { Me } from '@rerun/contracts'
import { useEffect } from 'react'
import { AppState, type AppStateStatus } from 'react-native'

import { AuthProvider, storedWorkspaceId, useAuth } from './AuthProvider'

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void }
function deferred<T>(): Deferred<T> {
    let resolve!: (value: T) => void
    let reject!: (error: unknown) => void
    const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
    })
    return { promise, resolve, reject }
}

const meOf = (workspaceId: number, role = 'admin') => ({ workspace: { id: workspaceId, role, subscribed: true } }) as unknown as Me

const mockSession = { user: { id: 'user-1', email: 'person@example.com' }, access_token: 'jwt' }
// What supabase-js hands back when asked: a refreshed session once the one on screen has expired.
let mockStoredSession: typeof mockSession = mockSession
// supabase-js tells its listeners about a refresh before `getSession` answers with it.
let mockRefreshOnRead = false
// Supabase out of reach: supabase-js answers no session and says why, the phone still keeps its own.
let mockUnreachable = false
// What supabase-js answers once it is done asking Supabase again and again.
type Answer = { data: { session: typeof mockSession | null }; error: Error | null }
let mockPendingAnswer: Promise<Answer> | null = null
let mockKeychainLocked = false
let mockOnPhone: typeof mockSession | null = null
const mockSignOutSteps: string[] = []
let mockAuthListener: (event: string, session: unknown) => void = () => {}
jest.mock('@/auth/supabase', () => ({
    supabase: {
        auth: {
            getSession: async () => {
                if (mockRefreshOnRead) mockAuthListener('TOKEN_REFRESHED', mockStoredSession)
                if (mockPendingAnswer) return mockPendingAnswer
                if (mockKeychainLocked) throw new Error('errSecInteractionNotAllowed')
                if (mockUnreachable) return { data: { session: null }, error: new Error('The session refresh answered 500') }
                return { data: { session: mockStoredSession }, error: null }
            },
            onAuthStateChange: (listener: (event: string, session: unknown) => void) => {
                mockAuthListener = listener
                return { data: { subscription: { unsubscribe: () => {} } } }
            },
            signOut: async () => {
                mockSignOutSteps.push('session closed')
                return { error: null }
            },
        },
    },
    readStoredSession: async () => mockOnPhone,
    forgetStoredSession: async () => {
        mockSignOutSteps.push('session forgotten')
        mockOnPhone = null
    },
}))
let mockOwesSecondStep = false
jest.mock('@/auth/second-step', () => ({ readOwesSecondStep: async () => mockOwesSecondStep }))
const mockBootstrap = jest.fn<Promise<Me>, [string]>()
jest.mock('@/auth/sign-in', () => ({ bootstrap: (accessToken: string) => mockBootstrap(accessToken) }))
const mockFetchMe = jest.fn<Promise<Me>, [{ accessToken: string; workspaceId: number }]>()
jest.mock('@/api/account', () => ({ fetchMe: (caller: { accessToken: string; workspaceId: number }) => mockFetchMe(caller) }))
jest.mock('@/api/client', () => {
    class ApiError extends Error {
        status: number
        code: string | null
        constructor(httpStatus: number, code: string | null = null) {
            super(`HTTP ${httpStatus}`)
            this.status = httpStatus
            this.code = code
        }
    }
    return { ApiError }
})
const mockClearLocalCache = jest.fn()
// The account as the disk would keep it: what `load` is told to keep, as the real cache does.
let mockCached: Me | null = null
jest.mock('@/data/local-cache', () => ({
    cachedMe: () => ({
        read: () => mockCached,
        load: (fetch: () => Promise<Me>, keep?: (value: Me) => boolean) =>
            fetch().then(value => {
                if (keep?.(value) ?? true) mockCached = value
                return value
            }),
    }),
    clearLocalCache: () => mockClearLocalCache(),
}))
let mockRecordings: { userId: string }[] = []
jest.mock('@/data/voice-drafts', () => ({
    dropKeptRecordings: (gone: (recording: { userId: string }) => boolean) => void (mockRecordings = mockRecordings.filter(recording => !gone(recording))),
}))
const mockStore = new Map<string, string>()
// Who may read each entry: the Keychain keeps it beside the value.
const mockAccess = new Map<string, string | undefined>()
jest.mock('expo-secure-store', () => ({
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
    getItemAsync: async (key: string) => mockStore.get(key) ?? null,
    setItemAsync: async (key: string, value: string, options?: { keychainAccessible?: string }) => {
        mockStore.set(key, value)
        mockAccess.set(key, options?.keychainAccessible)
    },
    deleteItemAsync: async (key: string) => void mockStore.delete(key),
}))
jest.mock('@/auth/google', () => ({ forgetGoogleAccount: () => {} }))
jest.mock('@/lib/analytics', () => ({ identifyPerson: () => {}, registerWorkspace: () => {}, forgetPerson: async () => {} }))
jest.mock('@/notifications/push', () => ({ registerDevice: async ({ accessToken }: { accessToken: string }, push?: boolean) => void mockSignOutSteps.push(`device registered with ${accessToken}${push === undefined ? '' : `, push ${push}`}`), unregisterDevice: async ({ accessToken }: { accessToken: string }) => void mockSignOutSteps.push(`device unregistered with ${accessToken}`) }))
const mockClearWidgets = jest.fn(async () => {})
jest.mock('@/widgets/refresh', () => ({ clearWidgets: () => mockClearWidgets() }))
const mockForgetSupportChat = jest.fn()
jest.mock('@/components/home/account-actions', () => ({ forgetSupportChat: () => mockForgetSupportChat() }))

function Probe({ onAuth }: { onAuth: (value: ReturnType<typeof useAuth>) => void }) {
    const value = useAuth()
    useEffect(() => {
        onAuth(value)
    })
    return null
}

let auth: ReturnType<typeof useAuth>
let rendered: { unmount: () => void } | null = null
afterEach(() => {
    rendered?.unmount()
    rendered = null
})

async function renderSignedIn() {
    rendered = await render(
        <AuthProvider>
            <Probe onAuth={value => (auth = value)} />
        </AuthProvider>
    )
    await act(async () => {})
}

const B = 18259
const A = 1

describe('the second step of a sign-in', () => {
    beforeEach(() => {
        mockStore.clear()
        mockBootstrap.mockReset()
        mockBootstrap.mockResolvedValue(meOf(B))
    })
    afterEach(() => {
        mockOwesSecondStep = false
    })

    it('keeps a session that owes its second step out of the app, and the hub unasked', async () => {
        mockOwesSecondStep = true
        await renderSignedIn()
        expect(auth.ready).toBe(true)
        expect(auth.session).toBeNull()
        expect(auth.secondStep).toBe(mockSession)
        expect(mockBootstrap).not.toHaveBeenCalled()
    })

    it('lets a session that owes nothing in', async () => {
        await renderSignedIn()
        expect(auth.session).toBe(mockSession)
        expect(auth.secondStep).toBeNull()
        expect(mockBootstrap).toHaveBeenCalledWith('jwt')
    })

    it('keeps the app on screen while a refreshed token is checked again', async () => {
        const seen: { ready: boolean; signedIn: boolean }[] = []
        rendered = await render(
            <AuthProvider>
                <Probe onAuth={value => seen.push({ ready: value.ready, signedIn: Boolean(value.session) })} />
            </AuthProvider>
        )
        await act(async () => {})
        const before = seen.length
        await act(async () => {
            mockAuthListener('TOKEN_REFRESHED', { ...mockSession, access_token: 'jwt-refreshed' })
        })
        expect(seen.length).toBeGreaterThan(before)
        expect(seen.slice(before)).toEqual(seen.slice(before).map(() => ({ ready: true, signedIn: true })))
    })

    it('holds a refreshed session that still owes its second step until it is raised', async () => {
        mockOwesSecondStep = true
        await renderSignedIn()
        expect(auth.secondStep).toBe(mockSession)
        mockOwesSecondStep = false
        const raised = { ...mockSession, access_token: 'jwt-aal2' }
        await act(async () => {
            mockAuthListener('MFA_CHALLENGE_VERIFIED', raised)
        })
        expect(auth.secondStep).toBeNull()
        expect(auth.session).toBe(raised)
    })

    it('checks the same person again after a sign-out, before letting their new session in', async () => {
        const seen: { signedIn: boolean; secondStep: boolean }[] = []
        rendered = await render(
            <AuthProvider>
                <Probe
                    onAuth={value => {
                        auth = value
                        seen.push({ signedIn: Boolean(value.session), secondStep: Boolean(value.secondStep) })
                    }}
                />
            </AuthProvider>
        )
        await act(async () => {})
        expect(auth.session).toBe(mockSession)
        await act(async () => {
            await auth.signOut()
        })
        mockBootstrap.mockClear()

        mockOwesSecondStep = true
        const before = seen.length
        await act(async () => {
            mockAuthListener('SIGNED_IN', mockSession)
        })
        expect(seen.slice(before).some(state => state.signedIn)).toBe(false)
        expect(auth.secondStep).toBe(mockSession)
        expect(mockBootstrap).not.toHaveBeenCalled()
    })

    // RER-481: the phone's own check missed the second step (it failed, or the account turned it on
    // after this token was issued), and the hub refuses every call: the app stood on an empty Home for good.
    it('sends a session the hub refuses for its missing second step to the second step', async () => {
        const { ApiError } = jest.requireMock('@/api/client') as { ApiError: new (status: number, code?: string) => Error }
        mockBootstrap.mockRejectedValue(new ApiError(401, 'twoStepRequired'))
        await renderSignedIn()
        expect(auth.session).toBeNull()
        expect(auth.secondStep).toBe(mockSession)
    })

    it('keeps a session the hub refuses for another reason out of the second step', async () => {
        const { ApiError } = jest.requireMock('@/api/client') as { ApiError: new (status: number, code?: string) => Error }
        mockBootstrap.mockRejectedValue(new ApiError(401, 'notAuthenticated'))
        await renderSignedIn()
        expect(auth.session).toBe(mockSession)
        expect(auth.secondStep).toBeNull()
    })
})

describe('the active workspace', () => {
    beforeEach(() => {
        mockStore.clear()
        mockAccess.clear()
        mockCached = null
        mockBootstrap.mockReset()
        mockFetchMe.mockReset()
    })

    it('keeps the picked workspace readable on a locked phone, and saves again one an older build kept for an unlocked phone only', async () => {
        mockBootstrap.mockResolvedValue(meOf(B))
        mockFetchMe.mockImplementation(async ({ workspaceId }) => meOf(workspaceId))
        await renderSignedIn()
        await act(() => auth.switchWorkspace(A))
        expect(mockAccess.get('rerun.workspace-id')).toBe('AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY')

        mockAccess.set('rerun.workspace-id', undefined)
        expect(await storedWorkspaceId()).toBe(A)
        await waitFor(() => expect(mockAccess.get('rerun.workspace-id')).toBe('AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY'))
    })

    it('keeps the workspace a push switched to when the launch read of the account answers after it, on screen and on disk', async () => {
        const launchRead = deferred<Me>()
        mockBootstrap.mockReturnValue(launchRead.promise)
        mockFetchMe.mockImplementation(async ({ workspaceId }) => meOf(workspaceId))
        await renderSignedIn()

        await act(() => auth.switchWorkspace(A))
        await act(async () => launchRead.resolve(meOf(B)))

        expect(auth.me?.workspace.id).toBe(A)
        expect(mockCached?.workspace.id).toBe(A)
    })

    it('follows the last switch asked for when an earlier one answers after it', async () => {
        mockBootstrap.mockResolvedValue(meOf(B))
        await renderSignedIn()

        const C = 42
        const switchToA = deferred<Me>()
        mockFetchMe.mockImplementation(({ workspaceId }) => (workspaceId === A ? switchToA.promise : Promise.resolve(meOf(workspaceId))))
        const switchingToA = auth.switchWorkspace(A)
        await act(() => auth.switchWorkspace(C))
        await act(async () => {
            switchToA.resolve(meOf(A))
            await switchingToA
        })

        expect(auth.me?.workspace.id).toBe(C)
        expect(mockCached?.workspace.id).toBe(C)
        expect(mockStore.get('rerun.workspace-id')).toBe(String(C))
    })

    it('keeps the workspace a push switched to when a refresh of the previous one answers after it', async () => {
        mockBootstrap.mockResolvedValue(meOf(B))
        await renderSignedIn()
        expect(auth.me?.workspace.id).toBe(B)

        const refreshOfB = deferred<Me>()
        mockFetchMe.mockImplementation(({ workspaceId }) => (workspaceId === B ? refreshOfB.promise : Promise.resolve(meOf(workspaceId))))
        const refreshing = auth.refreshMe()
        await act(() => auth.switchWorkspace(A))
        await act(async () => {
            refreshOfB.resolve(meOf(B))
            await refreshing
        })

        expect(auth.me?.workspace.id).toBe(A)
    })

    it('stays on the workspace it was on when the switch is refused, and still takes its refreshes', async () => {
        const { ApiError } = jest.requireMock('@/api/client') as { ApiError: new (status: number) => Error }
        mockBootstrap.mockResolvedValue(meOf(B))
        await renderSignedIn()

        mockFetchMe.mockImplementation(async ({ workspaceId }) => {
            if (workspaceId === A) throw new ApiError(403)
            return meOf(workspaceId, 'member')
        })
        await act(async () => {
            await expect(auth.switchWorkspace(A)).rejects.toThrow('HTTP 403')
        })
        expect(auth.me?.workspace.id).toBe(B)

        await act(() => auth.refreshMe())
        expect(auth.me?.workspace).toMatchObject({ id: B, role: 'member' })
    })
})

describe('signing out', () => {
    beforeEach(() => {
        mockCached = null
    })
    afterEach(() => {
        mockStoredSession = mockSession
        mockRefreshOnRead = false
    })

    it('empties the widgets and the lock screen of the crew it showed', async () => {
        mockClearWidgets.mockClear()
        mockBootstrap.mockResolvedValue(meOf(B))
        await renderSignedIn()

        await act(() => auth.signOut())

        expect(auth.me).toBeNull()
        expect(mockClearWidgets).toHaveBeenCalledTimes(1)
    })

    it('drops the voice messages the person had not sent, and only theirs', async () => {
        mockRecordings = [{ userId: 'user-1' }, { userId: 'user-2' }]
        mockBootstrap.mockResolvedValue(meOf(B))
        await renderSignedIn()

        await act(() => auth.signOut())

        expect(mockRecordings).toEqual([{ userId: 'user-2' }])
    })

    it('keeps the voice messages not sent when the session ends on its own', async () => {
        mockRecordings = [{ userId: 'user-1' }]
        mockBootstrap.mockResolvedValue(meOf(B))
        await renderSignedIn()

        await act(async () => mockAuthListener('SIGNED_OUT', null))

        expect(auth.session).toBeNull()
        expect(mockRecordings).toEqual([{ userId: 'user-1' }])
    })

    it('unbinds the support chat, so the next account on this phone does not read its conversation', async () => {
        mockForgetSupportChat.mockClear()
        mockBootstrap.mockResolvedValue(meOf(B))
        await renderSignedIn()

        await act(() => auth.signOut())

        expect(mockForgetSupportChat).toHaveBeenCalled()
    })

    // RER-675: the phone kept ringing for nobody, and its next account got no push for a month.
    it('unregisters the phone with a fresh token before the session closes, even before the account has loaded', async () => {
        mockSignOutSteps.length = 0
        mockBootstrap.mockReturnValue(deferred<Me>().promise)
        await renderSignedIn()
        expect(auth.me).toBeNull()
        mockStoredSession = { ...mockSession, access_token: 'jwt-refreshed' }

        await act(() => auth.signOut())

        expect(mockSignOutSteps).toEqual(['device unregistered with jwt-refreshed', 'session closed'])
    })

    it('keeps the person signed out when reading the token refreshes it on the way', async () => {
        mockBootstrap.mockResolvedValue(meOf(B))
        await renderSignedIn()
        expect(auth.me?.workspace.id).toBe(B)
        mockSignOutSteps.length = 0
        mockStoredSession = { ...mockSession, access_token: 'jwt-refreshed' }
        mockRefreshOnRead = true

        await act(() => auth.signOut())
        await act(async () => {})

        expect(auth.session).toBeNull()
        expect(auth.me).toBeNull()
        expect(mockSignOutSteps).toEqual(['device unregistered with jwt-refreshed', 'session closed'])
    })
})

// RER-2106: a 500 of Supabase as the app opened showed the sign-in screen to a person who never signed out.
describe('opening while Supabase does not answer', () => {
    beforeEach(() => {
        mockStore.clear()
        mockSignOutSteps.length = 0
        mockClearLocalCache.mockClear()
        mockBootstrap.mockReset()
        mockBootstrap.mockResolvedValue(meOf(B, 'owner'))
        mockUnreachable = true
        mockOnPhone = mockSession
        mockCached = meOf(B)
    })
    afterEach(() => {
        mockUnreachable = false
        mockOnPhone = null
        mockCached = null
        mockOwesSecondStep = false
    })

    it('opens the app on the session and the account the phone keeps, and asks the hub nothing', async () => {
        await renderSignedIn()
        await act(async () => mockAuthListener('INITIAL_SESSION', null))

        expect(auth.ready).toBe(true)
        expect(auth.session).toBe(mockSession)
        expect(auth.me?.workspace.id).toBe(B)
        expect(mockClearLocalCache).not.toHaveBeenCalled()
        expect(mockBootstrap).not.toHaveBeenCalled()
        expect(mockSignOutSteps).toEqual([])
    })

    it('reads the account again and registers the phone once the session is refreshed', async () => {
        await renderSignedIn()
        mockUnreachable = false
        await act(async () => mockAuthListener('TOKEN_REFRESHED', { ...mockSession, access_token: 'jwt-refreshed' }))

        expect(mockBootstrap).toHaveBeenCalledTimes(1)
        expect(auth.me?.workspace.role).toBe('owner')
        expect(mockSignOutSteps).toEqual(['device registered with jwt-refreshed'])
    })

    it('still holds someone who owes their second step out of the app', async () => {
        mockOwesSecondStep = true
        await renderSignedIn()
        expect(auth.session).toBeNull()
        expect(auth.secondStep).toBe(mockSession)
    })

    it('waits for the phone to be unlocked when a push opened the app before', async () => {
        mockUnreachable = false
        mockKeychainLocked = true
        const wasActive = AppState.currentState
        AppState.currentState = 'background'
        let unlock: (state: AppStateStatus) => void = () => {}
        const listening = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
            unlock = listener
            return { remove: () => {} } as ReturnType<typeof AppState.addEventListener>
        })
        await renderSignedIn()
        expect(auth.ready).toBe(false)
        expect(mockClearLocalCache).not.toHaveBeenCalled()

        mockKeychainLocked = false
        await act(async () => unlock('active'))
        expect(auth.ready).toBe(true)
        expect(auth.session).toBe(mockSession)
        AppState.currentState = wasActive
        listening.mockRestore()
    })

    it('shows the sign-in when the phone keeps no session', async () => {
        mockOnPhone = null
        await renderSignedIn()
        expect(auth.ready).toBe(true)
        expect(auth.session).toBeNull()
        expect(mockClearLocalCache).toHaveBeenCalled()
    })

    it('takes the session off the phone when the person signs out', async () => {
        await renderSignedIn()
        await act(() => auth.signOut())
        expect(auth.session).toBeNull()
        expect(mockOnPhone).toBeNull()
        expect(mockSignOutSteps).toEqual(['session forgotten'])
    })

    describe('and supabase-js keeps asking it', () => {
        const PATIENCE_MS = 3_000
        const pass = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))
        let answer: (value: Answer) => void

        beforeEach(async () => {
            jest.useFakeTimers()
            const pending = deferred<Answer>()
            mockPendingAnswer = pending.promise
            answer = pending.resolve
            await renderSignedIn()
        })
        afterEach(() => {
            mockPendingAnswer = null
            jest.useRealTimers()
        })

        it('opens the app on what the phone keeps after a few seconds, not before', async () => {
            await pass(PATIENCE_MS - 100)
            expect(auth.ready).toBe(false)

            await pass(200)
            expect(auth.ready).toBe(true)
            expect(auth.session).toBe(mockSession)
            expect(auth.me?.workspace.id).toBe(B)
            expect(mockBootstrap).not.toHaveBeenCalled()
            expect(mockSignOutSteps).toEqual([])
        })

        it('reads the account again and registers the phone once, when the refresh goes through', async () => {
            await pass(PATIENCE_MS)
            const refreshed = { ...mockSession, access_token: 'jwt-refreshed' }
            mockStoredSession = refreshed
            mockPendingAnswer = null
            mockUnreachable = false
            await act(async () => mockAuthListener('TOKEN_REFRESHED', refreshed))
            await act(async () => answer({ data: { session: refreshed }, error: null }))
            mockStoredSession = mockSession

            expect(auth.session).toBe(refreshed)
            expect(mockBootstrap).toHaveBeenCalledTimes(1)
            expect(auth.me?.workspace.role).toBe('owner')
            expect(mockSignOutSteps).toEqual(['device registered with jwt-refreshed'])
        })

        it('goes back to the sign-in when Supabase refuses the session', async () => {
            await pass(PATIENCE_MS)
            mockOnPhone = null
            await act(async () => answer({ data: { session: null }, error: null }))
            expect(auth.ready).toBe(true)
            expect(auth.session).toBeNull()
            expect(mockClearLocalCache).toHaveBeenCalled()
        })

        it('stays open when supabase-js gives up for now', async () => {
            await pass(PATIENCE_MS)
            await act(async () => answer({ data: { session: null }, error: new Error('The session refresh answered 500') }))
            expect(auth.session).toBe(mockSession)
            expect(mockClearLocalCache).not.toHaveBeenCalled()
        })

        it('takes the session off the phone without waiting for it, and lets the next person in', async () => {
            await pass(PATIENCE_MS)
            await act(async () => void auth.signOut())
            expect(auth.session).toBeNull()
            await pass(PATIENCE_MS)
            expect(mockOnPhone).toBeNull()
            expect(mockSignOutSteps).toEqual(['session forgotten'])

            const next = { user: { id: 'user-2', email: 'next@example.com' }, access_token: 'jwt-next' }
            await act(async () => mockAuthListener('SIGNED_IN', next))
            await act(async () => answer({ data: { session: null }, error: new Error('The session refresh answered 500') }))
            expect(auth.session).toBe(next)
        })
    })
})
