'use client'

import { personProperties } from '@/lib/analytics'
import { Database } from '@/app/api/database.types'
import { routes } from '@/lib/routes'
import { resetCrisp } from '@/lib/crisp'
import { dropWebPush } from '@/lib/notifications/web-push'
import { isSubscriptionEntitled, TRIAL_CARD_PROPERTY, trialArm } from '@rerun/cloud/billing'
import { createClient } from '@/supabase/client'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'
import { usePresenceHeartbeat } from '@/hooks/usePresenceHeartbeat'
import { useSessionReplay } from '@/hooks/useSessionReplay'
import { useRealtimeSubscription } from '@/supabase/useRealtimeSubscription'
import { enterActiveWorkspace, isWorkspaceSwitchInFlight } from '@/lib/workspace/workspace-switch'
import { opensOnHost, pickHostWorkspace, type HostMembership, type HostScope } from '@/lib/workspace/host-workspace'
import { clearTabWorkspace, forgetHostWorkspace, installWorkspaceHeader, pinTabWorkspace, readLastHostWorkspace, readTabWorkspace, readUrlWorkspace, rememberHostWorkspace } from '@/lib/workspace/tab-workspace'
import { PHONE_STATUS_COLUMNS, phoneStatusOf, type PhoneStatus } from '@rerun/cloud/phone'
import { awaitSignupStamp } from '@/supabase/session/signup-stamp'
import { Session } from '@supabase/supabase-js'
import { track, readAttribution, getCookie, identifyPerson, joinWorkspaceGroup, setSharedCookie, deleteSharedCookie } from '@rerun/analytics/client'
import { experimentProperties, readExperimentCookie, STALE_EXPERIMENT_PROPERTIES } from '@rerun/analytics/experiments'
import { SIGNUP_INTENT_COOKIE, prefixedAttribution, type SignupMethod } from '@rerun/analytics'
import { reportAffiliateSignup, type PermissionKey } from '@rerun/contracts'
import { ROLE_OF_MEMBERSHIP, permissionsOfMembership } from '@/lib/auth/role-permissions'
import { adEventId, clearSessionHintCookie, reportAdConversion } from '@rerun/contracts/browser'
import posthog from 'posthog-js'
import { useRouter } from 'next/navigation'
import { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { selectManyWithJoins, selectMaybeSingle, selectMaybeSingleWithJoins, selectSingle } from '../supabase-helpers'
import { SESSION_USER_COLUMNS, SESSION_WORKSPACE_COLUMNS } from './session-columns'
import { creditOf, sameApartFromCredit, useWorkspaceCreditStore } from '@/stores/workspace-credit.store'

type Workspace = Pick<
    Database['public']['Tables']['workspaces']['Row'],
    | 'id'
    | 'name'
    | 'icon_url'
    | 'plan'
    | 'stripe_customer_id'
    | 'max_agents'
    | 'max_seats'
    | 'model_access'
    | 'custom_integrations'
    | 'subscription_status'
    | 'current_period_end'
    | 'trial_ends_at'
    | 'rerun_used_micros'
    | 'rerun_budget_micros'
    | 'rerun_topup_micros'
    | 'rerun_period_anchor'
    | 'rerun_credit_paused_at'
    | 'onboarded_at'
    | 'boxes_archived_at'
    | 'pause_starts_at'
    | 'pause_ends_at'
    | 'locale'
    | 'timezone'
    | 'organization_id'
>
type User = Pick<Database['public']['Tables']['users']['Row'], 'id' | 'created_at' | 'workspace_id' | 'email_notification_prefs' | 'signed_up_at' | 'locale'>
type WorkspaceAnswers = Database['public']['Tables']['workspace_onboarding']['Row']['answers']
export type WorkspaceRole = Database['public']['Enums']['workspace_role']
export type BoxScope = 'all' | 'assigned'
type MemberNotificationPrefs = Database['public']['Tables']['workspace_members']['Row']['notification_prefs']

function toBoxScope(value: string | null | undefined): BoxScope {
    return value === 'assigned' ? 'assigned' : 'all'
}

const FRESH_SIGNUP_MS = 60 * 60 * 1000

type PhoneRead = { userId: string; status: PhoneStatus; number: string | null; promptDismissed: boolean }

function phoneReadOf(userId: string, row: { verified_at: string | null; skipped_at: string | null; unverifiable_at: string | null; phone: string | null; prompt_dismissed_at: string | null } | null): PhoneRead {
    return { userId, status: phoneStatusOf(row), number: row?.phone ?? null, promptDismissed: !!row?.prompt_dismissed_at }
}

installWorkspaceHeader()

export type SessionContextValue = {
    user: User | null
    workspace: Workspace | null
    // What the workspace's onboarding learned about the company (industry, tools…). Read once per
    // workspace and again when it is stamped onboarded, rather than streamed: it is only ever read
    // to pre-filter suggestions.
    workspaceAnswers: WorkspaceAnswers | null
    // Reads them again, for a caller that just changed them server-side. Optional for the labs' fixtures.
    refreshWorkspaceAnswers?: () => void
    // The caller's role in the tab's workspace, `null` until it is read. `role` is the legacy reading
    // (admin | member); `permissions` is what the role grants, before the organization's switches.
    role: WorkspaceRole | null
    roleId?: string | null
    permissions?: ReadonlySet<PermissionKey> | null
    // Whether the caller uses every Box open to the workspace or only the ones named to them,
    // `null` until it is read. Meaningless for an admin, who reaches every Box.
    boxScope: BoxScope | null
    // Here for the organization that runs the workspace, and invisible to its members. `undefined`
    // until it is read.
    organizationStaff?: boolean
    // The caller's own notification settings in the tab's workspace: `null` while the account's apply,
    // `undefined` until it is read.
    memberNotificationPrefs?: MemberNotificationPrefs
    workspaces: Workspace[]
    session: Session | null
    // `null` until it is read.
    phoneStatus: PhoneStatus | null
    // The number on the account's row, verified or not: the prompt fills its field with it.
    phoneNumber: string | null
    // "Later" was answered to the prompt that asks for the number.
    phonePromptDismissed: boolean
    refreshPhoneStatus: () => Promise<void>
    loading: boolean
    signOut: () => Promise<void>
    // On-demand re-read of the workspace row, for a caller that just changed it server-side and
    // cannot wait on the realtime channel.
    refreshWorkspace: () => Promise<void>
    // Same for the `users` row: the signup form calls it once the server has stamped the signup.
    refreshUser: () => Promise<void>
}

const SessionContext = createContext<SessionContextValue | null>(null)

// What the server already read for the page it renders, so the board does not wait for the browser
// to read it again.
export type InitialSession = { user: User; workspace: Workspace; role: WorkspaceRole; roleId: string | null; permissions: PermissionKey[]; boxScope: string; organizationStaff: boolean; notificationPrefs: MemberNotificationPrefs }

type LoadedRole = { workspaceId: number; role: WorkspaceRole; roleId: string | null; permissions: ReadonlySet<PermissionKey>; boxScope: BoxScope; organizationStaff: boolean; notificationPrefs: MemberNotificationPrefs }

// `hostScope` is which workspaces the host opens, as the server said: the two pick by the same rule.
export function SessionProvider({ children, initial = null, hostScope = null }: PropsWithChildren<{ initial?: InitialSession | null; hostScope?: HostScope | null }>) {
    const [user, setUser] = useState<User | null>(null)
    const [workspace, setWorkspace] = useState<Workspace | null>(null)
    const [loadedAnswers, setLoadedAnswers] = useState<{ workspaceId: number; answers: WorkspaceAnswers | null } | null>(null)
    const [loadedRole, setLoadedRole] = useState<LoadedRole | null>(null)
    const [roleReads, setRoleReads] = useState(0)
    const [answersReads, setAnswersReads] = useState(0)
    const [workspaces, setWorkspaces] = useState<Workspace[]>([])
    const [session, setSession] = useState<Session | null>(null)
    const [phoneRead, setPhoneRead] = useState<PhoneRead | null>(null)
    const [userLoading, setUserLoading] = useState(true)
    const [workspaceLoading, setWorkspaceLoading] = useState(true)
    const supabase = createClient()
    const router = useRouter()
    const sessionUserId = useRef<string | null>(null)
    const loadedUserIdRef = useRef<string | null>(null)
    const userReadSeq = useRef(0)
    const loadedWorkspaceRef = useRef<{ userId: string; workspaceId: number } | null>(null)
    const storedWorkspaceIdRef = useRef<number | null>(null)
    const initialRef = useRef(initial)
    // The workspace the server's render already read, with the caller's role in it: not read again.
    const givenWorkspaceRef = useRef<number | null>(null)

    // The `users` row is read from the auth events alone: INITIAL_SESSION fires as soon as the
    // listener is attached, so a read on mount on top of it fetched the same row twice.
    useEffect(() => {
        const {
            data: { subscription },
        } = supabase.auth.onAuthStateChange((event, session) => {
            // Signing into another account swaps the account under the app: the `users` row and the
            // workspace still in hand belong to the one being left behind, and the fetch that
            // replaces them is asynchronous. Dropping them here, loading flags included, is what
            // keeps everything reading the session from deciding on that stale identity in between.
            const nextUserId = session?.user?.id ?? null
            const previousUserId = sessionUserId.current
            const switchedAccount = event !== 'INITIAL_SESSION' && event !== 'SIGNED_OUT' && nextUserId !== previousUserId
            sessionUserId.current = nextUserId
            if (switchedAccount) {
                if (previousUserId) resetCrisp()
                setUser(null)
                setUserLoading(true)
                setWorkspace(null)
                setWorkspaceLoading(true)
                useBoardStore.getState().reset()
                useForemanStore.getState().reset()
                clearTabWorkspace()
                // Every event until the new workspace loads would otherwise carry the one left behind.
                posthog.unregister('workspace_id')
                posthog.resetGroups()
            }

            if (event === 'SIGNED_OUT') {
                useBoardStore.getState().reset()
                clearTabWorkspace()
                forgetHostWorkspace()
                posthog.reset()
                resetCrisp()
                // The middleware clears it too, but the navigation that follows a sign-out can be
                // served from the router cache without ever reaching it, and the landing would keep
                // offering a dashboard to someone who just left.
                clearSessionHintCookie()
                setUser(null)
                setWorkspace(null)
                setWorkspaces([])
            }
            setSession(session)
            // A refreshed token carries the same account: the row it would read back is the one in
            // hand, and the realtime channel below already follows its changes.
            if (event === 'TOKEN_REFRESHED' && !switchedAccount && loadedUserIdRef.current === nextUserId) return
            if (event === 'INITIAL_SESSION' && applyInitialSession(nextUserId)) return
            fetchUser()
        })

        return () => subscription.unsubscribe()
    }, [])

    // Keyed on what the read depends on, not on the row object: every realtime update of `users`
    // hands a new object, and each one used to re-read the workspace. `user.workspace_id` is the
    // tab's own workspace, which a switch made in another tab leaves alone. Should it still move,
    // the app reloads like any switch: swapping the context alone would leave every cache and
    // store on the previous workspace.
    useEffect(() => {
        if (!user?.workspace_id) return
        const loaded = loadedWorkspaceRef.current
        if (loaded?.userId === user.id && loaded.workspaceId !== user.workspace_id) {
            if (!isWorkspaceSwitchInFlight()) enterActiveWorkspace()
            return
        }
        loadedWorkspaceRef.current = { userId: user.id, workspaceId: user.workspace_id }
        pinTabWorkspace(user.workspace_id)
        if (hostScope?.organizationId) rememberHostWorkspace(user.workspace_id)
        if (givenWorkspaceRef.current === user.workspace_id) return
        fetchWorkspace()
    }, [user?.id, user?.workspace_id])

    useEffect(() => {
        if (user?.id) {
            fetchWorkspaces()
        }
    }, [user?.id])

    const workspaceId = workspace?.id ?? null
    const memberId = user?.id ?? null
    const role = loadedRole && loadedRole.workspaceId === workspaceId ? loadedRole.role : null
    const roleId = loadedRole && loadedRole.workspaceId === workspaceId ? loadedRole.roleId : null
    const permissions = loadedRole && loadedRole.workspaceId === workspaceId ? loadedRole.permissions : null
    const boxScope = loadedRole && loadedRole.workspaceId === workspaceId ? loadedRole.boxScope : null
    const organizationStaff = loadedRole && loadedRole.workspaceId === workspaceId ? loadedRole.organizationStaff : undefined
    const memberNotificationPrefs = loadedRole && loadedRole.workspaceId === workspaceId ? loadedRole.notificationPrefs : undefined
    useEffect(() => {
        if (!memberId || workspaceId === null) return
        if (roleReads === 0 && givenWorkspaceRef.current === workspaceId) return
        let cancelled = false
        void selectMaybeSingleWithJoins(supabase, 'workspace_members', ['role', 'role_id', 'box_scope', 'organization_staff', 'notification_prefs'] as const, ROLE_OF_MEMBERSHIP, { user_id: memberId, workspace_id: workspaceId }).then(({ data }) => {
            if (!cancelled && data) setLoadedRole({ workspaceId, role: data.role, roleId: data.role_id, permissions: permissionsOfMembership(data), boxScope: toBoxScope(data.box_scope), organizationStaff: data.organization_staff, notificationPrefs: data.notification_prefs })
        })
        return () => {
            cancelled = true
        }
    }, [memberId, workspaceId, roleReads])

    // Keyed by workspace so a switch never shows the previous workspace's answers while the new ones load.
    const workspaceAnswers = loadedAnswers && loadedAnswers.workspaceId === workspaceId ? loadedAnswers.answers : null
    useEffect(() => {
        if (workspaceId === null) return
        let cancelled = false
        void selectMaybeSingle(supabase, 'workspace_onboarding', ['answers'] as const, { workspace_id: workspaceId }).then(({ data }) => {
            if (!cancelled) setLoadedAnswers({ workspaceId, answers: data?.answers ?? null })
        })
        return () => {
            cancelled = true
        }
    }, [workspaceId, workspace?.onboarded_at, answersReads])
    const refreshWorkspaceAnswers = useCallback(() => setAnswersReads(reads => reads + 1), [])

    // `personProperties` flags the team so PostHog filters it out of every funnel, and the $set_once UTMs
    // freeze first-touch attribution on the person even when the event-level cookie is gone.
    useEffect(() => {
        const email = session?.user?.email
        if (email) {
            identifyPerson(email, personProperties(email), prefixedAttribution('initial_', readAttribution().first))
        }
    }, [session?.user?.email])

    // Super property: every client event carries the workspace it happened in, which is the id
    // Stripe metadata and the server-side lifecycle events are keyed on. The group is what PostHog
    // counts per workspace with, the server's events joining the same one. Both cleared by
    // posthog.reset() on sign-out.
    useEffect(() => {
        if (!workspace?.id) return
        posthog.register({ workspace_id: workspace.id })
        joinWorkspaceGroup(workspace.id, { name: workspace.name })
    }, [workspace?.id, workspace?.name])

    // The A/B test arm is drawn on the landing and lives in the `rerun-ab` cookie, set on `.rerun.build`:
    // reading it again here is what makes the app's events carry the arm, from signup to activation.
    // Relying on PostHog's super property propagation would not be enough, its persistence is
    // `localStorage+cookie` and localStorage does not cross subdomains. Replayed on every identity
    // change, because `posthog.reset()` clears them. The person property, set once, is what splits
    // `trial_started`, sent by the server without any super property, even when the landing's
    // anonymous person was never merged into this one.
    useEffect(() => {
        for (const stale of STALE_EXPERIMENT_PROPERTIES) posthog.unregister(stale)
        const properties = experimentProperties(readExperimentCookie())
        if (Object.keys(properties).length === 0) return
        posthog.register(properties)
        posthog.setPersonProperties(undefined, properties)
    }, [session?.user?.id])

    // The trial test is drawn from the workspace, so only a workspace still facing the offer is
    // enrolled. The person property, set once, is what splits the server-side events
    // (`trial_started`, `subscription_started`), which carry no super property.
    const trialTestArm = workspace && !workspace.trial_ends_at && !isSubscriptionEntitled(workspace.subscription_status) ? trialArm(workspace.id) : null
    useEffect(() => {
        if (!trialTestArm) return
        posthog.register({ [TRIAL_CARD_PROPERTY]: trialTestArm })
        posthog.setPersonProperties(undefined, { [TRIAL_CARD_PROPERTY]: trialTestArm })
    }, [trialTestArm, session?.user?.id])

    // The intent cookie says an account is about to be born: every sign-in path that can land on an
    // account already signed up leaves it out, or has it cleared (`/auth/callback` for Google). It is
    // emitted once `signed_up_at` reaches this row, the server stamping it the moment the account is
    // provisioned. The freshness window only guards against a forgotten cookie.
    const signedUpAt = user?.id === session?.user?.id ? user?.signed_up_at : null
    useEffect(() => {
        const authUser = session?.user
        if (!authUser || !signedUpAt) return
        if (getCookie('rr_signup_at')) return
        const method = getCookie(SIGNUP_INTENT_COOKIE) as SignupMethod | undefined
        if (!method) return
        if (Date.now() - Date.parse(signedUpAt) > FRESH_SIGNUP_MS) {
            deleteSharedCookie(SIGNUP_INTENT_COOKIE)
            return
        }
        // The first touch is frozen on the person and rides every event as `ft_*`, the last one follows the latest campaign it came on.
        const { first, last } = readAttribution()
        track('account_created', { method, ...prefixedAttribution('last_', last) }, { setOnce: prefixedAttribution('initial_', first), set: prefixedAttribution('last_', last) })
        // The only moment an affiliate can be credited: the referral cookie is still there, and
        // this effect is the one place that knows the account is new rather than merely signed in.
        reportAffiliateSignup({ email: authUser.email, externalUserId: authUser.id })
        reportAdConversion({ event: 'CompleteRegistration', eventId: adEventId.registration(authUser.id) })
        setSharedCookie('rr_signup_at', String(Date.now()))
        deleteSharedCookie(SIGNUP_INTENT_COOKIE)
    }, [session?.user?.id, signedUpAt])

    const accountId = session?.user?.id ?? null

    // A row read before the server stamped the signup keeps being asked for the stamp: it normally
    // comes back through realtime, and this covers a socket that missed it, which a mobile webview
    // that had just reconnected once managed, leaving the tab without a wall nor a foreman.
    useEffect(() => {
        if (!accountId || user?.id !== accountId || user.signed_up_at) return
        const controller = new AbortController()
        void awaitSignupStamp(async () => (await selectMaybeSingle(supabase, 'users', ['signed_up_at'] as const, { id: accountId })).data?.signed_up_at ?? null, controller.signal).then(stamp => {
            if (stamp) setUser(previous => (previous?.id === accountId ? { ...previous, signed_up_at: stamp } : previous))
        })
        return () => controller.abort()
    }, [accountId, user?.id, user?.signed_up_at])

    // Where this account stands with its phone number, for the getting-started list and the prompt
    // that asks for it. Read once the signup is stamped, so an account being born is read as itself.
    const readPhoneStatus = useCallback(async () => {
        if (!accountId) return null
        const { data, error } = await selectMaybeSingle(supabase, 'user_phones', [...PHONE_STATUS_COLUMNS, 'phone', 'prompt_dismissed_at'] as const, { user_id: accountId })
        // Unknown rather than "no number": a failed read must not ask a verified account again.
        if (error) return null
        return phoneReadOf(accountId, data)
    }, [accountId])
    useEffect(() => {
        if (signedUpAt) void readPhoneStatus().then(setPhoneRead)
    }, [signedUpAt, readPhoneStatus])
    const refreshPhoneStatus = useCallback(async () => setPhoneRead(await readPhoneStatus()), [readPhoneStatus])

    // Another tab, the installed app or a phone sign-in can verify the number: the status follows the
    // row. A resync waits for the signup like the first read.
    useRealtimeSubscription('user_phones', {
        channelId: 'phone-step-provider',
        filter: accountId ? { column: 'user_id', value: accountId } : undefined,
        enabled: !!accountId,
        // The first read above runs once the signup is known, alongside the join.
        resyncOnFirstJoin: false,
        onInsert: row => setPhoneRead(phoneReadOf(row.user_id, row)),
        onUpdate: row => setPhoneRead(phoneReadOf(row.user_id, row)),
        onResync: () => {
            if (signedUpAt) void refreshPhoneStatus()
        },
    })
    const phone = accountId && phoneRead?.userId === accountId ? phoneRead : null

    useRealtimeSubscription('users', {
        channelId: 'user-provider',
        filter: user?.id ? { column: 'id', value: user.id } : undefined,
        enabled: !!user?.id,
        onUpdate: updatedUser => {
            setUser(previous => ({ ...(updatedUser as User), workspace_id: previous?.workspace_id ?? updatedUser.workspace_id }))
            if (updatedUser.workspace_id !== storedWorkspaceIdRef.current) {
                storedWorkspaceIdRef.current = updatedUser.workspace_id
                void fetchWorkspaces()
            }
        },
        onResync: () => {
            if (accountId && !signedUpAt) void fetchUser()
        },
    })

    useRealtimeSubscription('workspaces', {
        channelId: 'workspace-provider',
        filter: user?.workspace_id ? { column: 'id', value: user.workspace_id } : undefined,
        enabled: !!user?.workspace_id,
        onUpdate: updatedWorkspace => showWorkspace(updatedWorkspace as Workspace),
    })

    useRealtimeSubscription('workspace_members', {
        channelId: 'workspace-members-provider',
        filter: user?.id ? { column: 'user_id', value: user.id } : undefined,
        enabled: !!user?.id,
        onInsert: () => fetchWorkspaces(),
        // The row names its role, not what it grants: a change reads the membership again.
        onUpdate: row => {
            if (row.workspace_id === workspaceId) setRoleReads(reads => reads + 1)
        },
        // A DELETE reaches every tab of every workspace, unfiltered, with only its primary key (RER-796).
        onDelete: row => {
            if (row.user_id === user?.id) void fetchWorkspaces()
        },
        onResync: () => setRoleReads(reads => reads + 1),
        // The role came with the page or from the read above.
        resyncOnFirstJoin: false,
    })

    // An Admin writing the caller's role changes what they may do at once.
    useRealtimeSubscription('workspace_roles', {
        channelId: 'workspace-roles-provider',
        filter: workspaceId !== null ? { column: 'workspace_id', value: workspaceId } : undefined,
        enabled: workspaceId !== null && !!roleId,
        onUpdate: row => {
            if (row.id === roleId) setRoleReads(reads => reads + 1)
        },
        resyncOnFirstJoin: false,
    })

    // Applied once the browser knows its own account, never at the first render: the server's HTML
    // stays the one it drew, and a session of another account, or a tab pinned to another workspace,
    // keeps the reads below. They still run behind it and replace it with what they find.
    // The server verified this session and read its rows for the page it renders: they stand as they
    // are, and only a change, which realtime brings, is read again. Answers whether it applied.
    function applyInitialSession(accountId: string | null): boolean {
        const given = initialRef.current
        initialRef.current = null
        if (!given || given.user.id !== accountId) return false
        if (readUrlWorkspace() !== null) return false
        const pinned = readTabWorkspace()
        if (pinned !== null && pinned !== given.workspace.id) return false
        givenWorkspaceRef.current = given.workspace.id
        loadedUserIdRef.current = given.user.id
        storedWorkspaceIdRef.current = given.user.workspace_id
        setUser(given.user)
        setUserLoading(false)
        setWorkspace(given.workspace)
        setWorkspaceLoading(false)
        setLoadedRole({ workspaceId: given.workspace.id, role: given.role, roleId: given.roleId, permissions: new Set(given.permissions), boxScope: toBoxScope(given.boxScope), organizationStaff: given.organizationStaff, notificationPrefs: given.notificationPrefs })
        return true
    }

    // Only the latest read lands: an older one still in flight, the one SIGNED_IN fired before the
    // signup was stamped or the one for an account since left, would otherwise write over a newer row.
    // Without a session there is no row to read, only a refusal.
    async function fetchUser() {
        const seq = ++userReadSeq.current
        if (!sessionUserId.current) {
            loadedUserIdRef.current = null
            storedWorkspaceIdRef.current = null
            setUser(null)
            setUserLoading(false)
            return
        }
        const { data } = await selectSingle(supabase, 'users', SESSION_USER_COLUMNS, { id: sessionUserId.current })
        const tabUser = data && { ...data, workspace_id: await resolveTabWorkspace(data) }
        if (seq !== userReadSeq.current) return
        loadedUserIdRef.current = data?.id ?? null
        storedWorkspaceIdRef.current = data?.workspace_id ?? null
        setUser(tabUser)
        setUserLoading(false)
    }

    // The tab's pin stands only while the account still belongs to it: one left behind by another
    // account in this browser or a removal falls back on the stored workspace. Checked on the membership,
    // since every workspace row is readable. A workspace named in the URL comes first: it is the
    // landing of a flow that just moved the account (an accepted invitation).
    async function resolveTabWorkspace(row: User): Promise<number> {
        if (hostScope) {
            const memberships = await readMemberships(row.id)
            return pickHostWorkspace(hostScope, memberships, [readUrlWorkspace(), readTabWorkspace(), row.workspace_id, readLastHostWorkspace()]) ?? row.workspace_id
        }
        const pinned = readUrlWorkspace() ?? readTabWorkspace()
        if (pinned === null || pinned === row.workspace_id) return row.workspace_id
        const { data } = await selectMaybeSingle(supabase, 'workspace_members', ['workspace_id'] as const, { user_id: row.id, workspace_id: pinned })
        return data ? pinned : row.workspace_id
    }

    async function readMemberships(userId: string): Promise<HostMembership[]> {
        const rows = await readOwnRows(userId)
        return rows.flatMap(row => (row.workspace ? [{ workspaceId: row.workspace_id, organizationId: row.workspace.organization_id ?? null, joinedAt: row.created_at }] : []))
    }

    // The caller's memberships with their workspaces, in one read.
    async function readOwnRows(userId: string) {
        const { data } = await selectManyWithJoins(supabase, 'workspace_members', ['workspace_id', 'created_at'] as const, { workspace: { table: 'workspaces', foreignKey: 'workspaces!workspace_members_workspace_id_fkey', columns: SESSION_WORKSPACE_COLUMNS } } as const, { user_id: userId })
        return (data ?? []).sort((a, b) => a.workspace_id - b.workspace_id)
    }

    // The list of workspaces carries the open one too: a rename shows in both. A row whose credit alone
    // moved keeps its object, so nothing that reads the session renders again for it: the credit goes
    // to its own store (`useRerunCredit`).
    function showWorkspace(row: Workspace | null) {
        const shown = row && (Object.fromEntries(SESSION_WORKSPACE_COLUMNS.map(column => [column, (row as Record<string, unknown>)[column]])) as Workspace)
        if (shown) useWorkspaceCreditStore.setState({ workspaceId: shown.id, credit: creditOf(shown) })
        const unchanged = (current: Workspace | null) => !!current && !!shown && current.id === shown.id && sameApartFromCredit(current, shown, SESSION_WORKSPACE_COLUMNS)
        setWorkspace(current => (unchanged(current) ? current : shown))
        if (shown) setWorkspaces(list => (list.some(item => item.id === shown.id && !unchanged(item)) ? list.map(item => (item.id === shown.id ? shown : item)) : list))
    }

    async function fetchWorkspace() {
        const { data } = await selectSingle(supabase, 'workspaces', SESSION_WORKSPACE_COLUMNS, { id: user?.workspace_id })
        showWorkspace(data)
        setWorkspaceLoading(false)
    }

    async function fetchWorkspaces() {
        if (!user?.id) return
        const rows = await readOwnRows(user.id)
        const ids = rows.map(row => row.workspace_id)
        // Removed from the workspace this tab is on: it reloads onto the one the server moved the
        // account to. Not when that is the stored one, which would reload into the same place.
        const tabWorkspaceId = user.workspace_id
        if (tabWorkspaceId && tabWorkspaceId !== storedWorkspaceIdRef.current && !ids.includes(tabWorkspaceId) && !isWorkspaceSwitchInFlight()) {
            enterActiveWorkspace()
            return
        }
        setWorkspaces(rows.flatMap(row => (row.workspace && opensOnHost(hostScope, row.workspace.organization_id) ? [row.workspace] : [])))
    }

    usePresenceHeartbeat(!!user?.id)
    useSessionReplay(workspace)

    const signOut = async () => {
        await dropWebPush()
        await supabase.auth.signOut({ scope: 'local' })
        router.push(routes.auth)
    }

    // The reads close over this render's rows; the callbacks handed out stay the same object.
    const latest = useRef({ signOut, fetchWorkspace, fetchUser })
    latest.current = { signOut, fetchWorkspace, fetchUser }
    const stableSignOut = useCallback(() => latest.current.signOut(), [])
    const refreshWorkspace = useCallback(() => latest.current.fetchWorkspace(), [])
    const refreshUser = useCallback(() => latest.current.fetchUser(), [])
    const loading = userLoading || workspaceLoading

    // A new value only when something in it changed: every `useSession()` renders again with it.
    const value = useMemo<SessionContextValue>(
        () => ({ user, workspace, workspaceAnswers, refreshWorkspaceAnswers, role, roleId, permissions, boxScope, organizationStaff, memberNotificationPrefs, workspaces, session, phoneStatus: phone?.status ?? null, phoneNumber: phone?.number ?? null, phonePromptDismissed: phone?.promptDismissed ?? false, refreshPhoneStatus, loading, signOut: stableSignOut, refreshWorkspace, refreshUser }),
        [user, workspace, workspaceAnswers, refreshWorkspaceAnswers, role, roleId, permissions, boxScope, organizationStaff, memberNotificationPrefs, workspaces, session, phone, refreshPhoneStatus, loading, stableSignOut, refreshWorkspace, refreshUser],
    )

    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

// For the render labs, which draw session-bound components with no signed-in user behind them.
export function SessionFixture({ value, children }: PropsWithChildren<{ value: SessionContextValue }>) {
    return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

// For forms also drawn outside the dashboard (/unsubscribe, the render labs), where no provider exists.
export function useOptionalSession() {
    return useContext(SessionContext)
}

export function useSession() {
    const context = useContext(SessionContext)
    if (!context) {
        throw new Error('useSession must be used within a SessionProvider')
    }
    return context
}

// An admin of the tab's workspace, as opposed to `useIsAdmin`, which is Rerun staff. False while the
// role is still loading, so an admin-only control starts disabled rather than flashing open.
export function useIsWorkspaceAdmin(): boolean {
    return useSession().role === 'admin'
}
