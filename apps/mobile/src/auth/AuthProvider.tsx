import { bestEffort, reportBestEffortFailure, sleep, type Me, type PermissionKey } from '@rerun/contracts'
import type { Session } from '@supabase/supabase-js'
import * as SecureStore from 'expo-secure-store'
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'

import { fetchMe } from '@/api/account'
import { workspacePermissions } from '@/auth/access'
import { ApiError } from '@/api/client'
import { forgetGoogleAccount } from '@/auth/google'
import { readOwesSecondStep } from '@/auth/second-step'
import { KEYCHAIN } from '@/auth/secure-storage'
import { bootstrap } from '@/auth/sign-in'
import { forgetStoredSession, readStoredSession, supabase } from '@/auth/supabase'
import { forgetSupportChat } from '@/components/home/account-actions'
import { cachedMe, clearLocalCache } from '@/data/local-cache'
import { dropKeptRecordings } from '@/data/voice-drafts'
import { forgetPerson, identifyPerson, registerWorkspace } from '@/lib/analytics'
import { whenUnlocked } from '@/lib/keychain-read'
import { registerDevice, unregisterDevice } from '@/notifications/push'
import { clearPushPortraits } from '@/notifications/push-portraits'
import { clearWatch } from '@/watch/sign-out'
import { clearWidgets } from '@/widgets/refresh'

// Each device keeps its own active workspace, as the hub expects: it is named on every request
// instead of moving the account's default under the web session.
const WORKSPACE_KEY = 'rerun.workspace-id'

// How long a screen waits for supabase-js to hand over the session: with an expired token and Supabase out of
// reach, it asks again for 25 seconds before it answers (RER-2106).
const SUPABASE_PATIENCE_MS = 3_000

type AuthState = {
    // False until the stored session has been read: the app shows nothing rather than flash sign-in.
    ready: boolean
    session: Session | null
    // Signed in with the first method of an account with two-step verification: the session waits
    // here, out of the app, until one of the account's methods raises it.
    secondStep: Session | null
    me: Me | null
    switchWorkspace: (workspaceId: number) => Promise<void>
    // Reads the account again, for what changes under it: a workspace that just started its plan.
    refreshMe: () => Promise<void>
    signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

// Builds before RER-1724 saved it readable only while unlocked: saved again once a launch, the next locked
// launch reads it. Once only, so an older read never lands over a workspace picked since.
let workspaceResaved = false

// Readable on a locked phone: CarPlay and a push answered from the car call the hub in its name.
export async function storedWorkspaceId(): Promise<number | null> {
    const raw = await SecureStore.getItemAsync(WORKSPACE_KEY)
    if (!raw || !/^\d+$/.test(raw)) return null
    if (!workspaceResaved) {
        workspaceResaved = true
        bestEffort(SecureStore.setItemAsync(WORKSPACE_KEY, raw, KEYCHAIN), 'mobile.workspace.resave')
    }
    return Number(raw)
}

// The account's default workspace comes back from bootstrap. The one this device last picked wins over
// it, unless the account has since left it.
async function loadMe(accessToken: string): Promise<Me> {
    const provisioned = await bootstrap(accessToken)
    const picked = await storedWorkspaceId()
    if (picked === null || picked === provisioned.workspace.id) return provisioned
    try {
        return await fetchMe({ accessToken, workspaceId: picked })
    } catch (error) {
        if (!(error instanceof ApiError) || (error.status !== 403 && error.status !== 404)) throw error
        await SecureStore.deleteItemAsync(WORKSPACE_KEY)
        return provisioned
    }
}

export function AuthProvider({ children }: { children: ReactNode }) {
    const [sessionRead, setSessionRead] = useState(false)
    const [rawSession, setRawSession] = useState<Session | null>(null)
    // Opened on the session the phone keeps while Supabase cannot refresh it: the hub would refuse its
    // token, so it is asked nothing until the refresh goes through.
    const [awaitingRefresh, setAwaitingRefresh] = useState(false)
    // Whether the person last checked still owes their second step. Kept per person, not per token: a
    // refreshed token is checked again behind the screen, which stays as it was meanwhile. Forgotten
    // at sign-out: the same person signing in again starts a session that has to be checked first.
    const [level, setLevel] = useState<{ userId: string; owes: boolean } | null>(null)
    const levelKnown = !rawSession || level?.userId === rawSession.user.id
    const owes = !!rawSession && levelKnown && !!level?.owes
    const rawUserId = rawSession?.user.id
    const session = rawSession && levelKnown && !owes ? rawSession : null
    const secondStep = owes ? rawSession : null
    const ready = sessionRead && levelKnown
    const [me, setMe] = useState<Me | null>(null)
    // The workspace last picked in this session: a read of the account sent before the pick (a refresh
    // as the app comes back to the foreground on a tapped push) must not take the person back.
    const picked = useRef<number | null>(null)
    const signingOut = useRef(false)
    const accepts = useCallback((next: Me) => picked.current === null || next.workspace.id === picked.current, [])
    const applyMe = useCallback(
        (next: Me) => {
            if (accepts(next)) setMe(next)
        },
        [accepts]
    )

    const leave = useCallback(() => {
        setRawSession(null)
        setAwaitingRefresh(false)
        setLevel(null)
        setMe(null)
        picked.current = null
        clearLocalCache()
        forgetSupportChat()
    }, [])

    useEffect(() => {
        let handedOver = false
        let openedEarly = false
        const open = (next: Session) => {
            setRawSession(next)
            setAwaitingRefresh(!handedOver)
        }
        // The account as last read: the home opens on it while the hub is asked again.
        const openWithAccount = (next: Session) => {
            open(next)
            setMe(cachedMe(next.user.id).read())
        }
        const readOnPhone = () =>
            readStoredSession().catch(failure => {
                reportBestEffortFailure(failure, 'mobile.auth.readStoredSession')
                return null
            })
        const restore = async () => {
            const reading = whenUnlocked(() => supabase.auth.getSession()).catch((error: unknown) => ({ data: { session: null }, error }))
            const inTime = await Promise.race([reading.then(() => true), sleep(SUPABASE_PATIENCE_MS).then(() => false)])
            if (!inTime) {
                const stored = await readOnPhone()
                if (stored && !handedOver) {
                    openedEarly = true
                    openWithAccount(stored)
                    setSessionRead(true)
                }
            }
            const { data, error } = await reading
            // Opened early, the app may be on its way out by now.
            if (signingOut.current) return
            if (data.session) handedOver = true
            if (openedEarly) {
                if (data.session) open(data.session)
                else if (!error) leave()
                return
            }
            // Supabase did not answer: the person is still signed in. A session it refused is gone from the phone.
            const restored = data.session ?? (error ? await readOnPhone() : null)
            if (restored) openWithAccount(restored)
            else leave()
            setSessionRead(true)
        }
        void restore()
        const { data: listener } = supabase.auth.onAuthStateChange((event, next) => {
            if (next && signingOut.current) return
            if (next) {
                handedOver = true
                open(next)
            }
            // It also says "nobody" when Supabase did not answer: `restore` tells the two apart.
            else if (event !== 'INITIAL_SESSION') leave()
        })
        return () => listener.subscription.unsubscribe()
    }, [leave])

    useEffect(() => {
        if (!rawSession) return
        let cancelled = false
        readOwesSecondStep(rawSession)
            .catch(() => false)
            .then(owesIt => {
                if (!cancelled) setLevel({ userId: rawSession.user.id, owes: owesIt })
            })
        return () => {
            cancelled = true
        }
    }, [rawSession])

    const email = session?.user.email
    useEffect(() => {
        if (email) identifyPerson(email)
    }, [email])

    const workspaceId = me?.workspace.id
    const accessToken = session?.access_token
    useEffect(() => {
        if (workspaceId) registerWorkspace(workspaceId)
    }, [workspaceId])

    // Keyed on the user, not the session: a token refresh hands back a new session for the same person.
    const userId = session?.user.id
    useEffect(() => {
        if (!userId || awaitingRefresh) return
        let cancelled = false
        supabase.auth
            .getSession()
            .then(({ data }) => {
                const signedIn = data.session
                return signedIn ? cachedMe(signedIn.user.id).load(() => loadMe(signedIn.access_token), accepts) : null
            })
            .then(result => {
                if (!cancelled && result) applyMe(result)
            })
            .catch(error => {
                // The phone's check missed it (it failed, or two-step was turned on after this token was issued): the hub's word wins.
                if (error instanceof ApiError && error.code === 'twoStepRequired') {
                    if (!cancelled) setLevel({ userId, owes: true })
                    return
                }
                console.warn('[auth] loading the account failed', error)
            })
        return () => {
            cancelled = true
        }
    }, [userId, awaitingRefresh, accepts, applyMe])

    const registerThisDevice = useEffectEvent((forWorkspace: number) => {
        if (!accessToken) return
        registerDevice({ accessToken, workspaceId: forWorkspace }).catch(error => console.warn('[push] registering the device failed', error))
    })
    // Once per signed-in person, not per refreshed token.
    useEffect(() => {
        if (workspaceId && !awaitingRefresh) registerThisDevice(workspaceId)
    }, [userId, workspaceId, awaitingRefresh])

    const switchWorkspace = useCallback(
        async (workspaceId: number) => {
            if (!session) return
            const previous = picked.current
            picked.current = workspaceId
            try {
                applyMe(await cachedMe(session.user.id).load(() => fetchMe({ accessToken: session.access_token, workspaceId }), accepts))
            } catch (error) {
                if (picked.current === workspaceId) picked.current = previous
                throw error
            }
            // A later switch has taken over: the store follows it, not this answer.
            if (picked.current !== workspaceId) return
            await SecureStore.setItemAsync(WORKSPACE_KEY, String(workspaceId), KEYCHAIN)
        },
        [session, accepts, applyMe]
    )

    const refreshMe = useCallback(async () => {
        if (!session || !me) return
        applyMe(await cachedMe(session.user.id).load(() => fetchMe({ accessToken: session.access_token, workspaceId: me.workspace.id }), accepts))
    }, [session, me, accepts, applyMe])

    // The screen leaves first: the hub call, supabase-js's lock or the auth event must never hold the
    // person on a home they asked to leave. A local sign-out still tells Supabase to revoke this
    // session's refresh token, and leaves the person's other devices signed in. The device is
    // unregistered before that, while the hub still accepts the session, with a token read again: the
    // one on screen may have expired in the background. Reading it may refresh it, and the refreshed
    // session must not bring the person back to the home.
    const signOut = useCallback(async () => {
        signingOut.current = true
        leave()
        dropKeptRecordings(recording => recording.userId === rawUserId)
        clearWidgets().catch(error => console.warn('[widgets] not cleared', error))
        clearWatch()
        clearPushPortraits().catch(error => console.warn('[push] portraits not cleared', error))
        const forgetSession = () => forgetStoredSession().catch(error => reportBestEffortFailure(error, 'mobile.auth.forgetStoredSession'))
        try {
            const reading = supabase.auth.getSession().then(
                ({ data }) => data.session,
                () => null
            )
            const fresh = await Promise.race([reading, sleep(SUPABASE_PATIENCE_MS).then(() => null)])
            if (fresh) await unregisterDevice({ accessToken: fresh.access_token }).catch(error => console.warn('[push] unregistering the device failed', error))
            // supabase-js is not asked to close a session it cannot hand over: it would wait on Supabase once
            // more, then close the one the person may have opened meanwhile.
            else await forgetSession()
            await SecureStore.deleteItemAsync(WORKSPACE_KEY).catch(() => {})
            const { error } = fresh ? await supabase.auth.signOut({ scope: 'local' }).catch((error: unknown) => ({ error })) : { error: null }
            if (error) {
                console.warn('[auth] signing out failed', error)
                await forgetSession()
            }
        } finally {
            signingOut.current = false
        }
        forgetGoogleAccount()
        forgetPerson().catch(() => {})
    }, [leave, rawUserId])

    return <AuthContext.Provider value={{ ready, session, secondStep, me, switchWorkspace, refreshMe, signOut }}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
    const value = useContext(AuthContext)
    if (!value) throw new Error('useAuth must be used inside AuthProvider')
    return value
}

// Read off the active workspace's account, so switching workspace switches the role with it.
export function useWorkspacePermissions(): ReadonlySet<PermissionKey> {
    const workspace = useAuth().me?.workspace
    return useMemo(() => workspacePermissions(workspace), [workspace])
}

export function useCan(key: PermissionKey): boolean {
    return useWorkspacePermissions().has(key)
}
