'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { isWhiteLabel, MESSAGE_LINK_PARAM, SESSION_LINK_PARAM } from '@rerun/contracts'
import { confirmTemplatePurchaseAction } from '@rerun/cloud/marketplace.client'
import { EngineWaitlistDialog } from '@/components/dialogs/EngineWaitlistDialog'
import { BuilderView } from '@/components/builder/BuilderView'
import { AgentPanel } from '@/components/agent/AgentPanel'
import { SimplePhoneHome } from '@/components/workspace-view/SimplePhoneHome'
import { SimpleWorkspace } from '@/components/workspace-view/SimpleWorkspace'
import { useWorkspaceView } from '@/components/workspace-view/WorkspaceViewProvider'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { FOREMAN_COLUMN_QUERY } from '@/lib/foreman-open'
import { useResolvedIsMobile } from '@rerun/ui/primitives'
import { ForemanDock } from '@/components/foreman/ForemanDock'
import { useForemanSurfaceOnFirstBox } from '@/components/foreman/useForemanSurfaceOnFirstBox'
import { PhoneVerificationDialog } from '@rerun/cloud/phone.client'
import { PostPaymentDialog, TemplatePurchaseSuccessDialog } from '@rerun/cloud/billing.client'
import { AgentShareDeepLinkDialog } from '@/components/dialogs/AgentShareDeepLinkDialog'
import { TemplateDeepLinkDialog } from '@/components/dialogs/TemplateDeepLinkDialog'
import { WorkspacePausedBanner } from '@/components/layout/WorkspacePausedBanner'
import { WorkspaceDialogs } from '@/components/layout/WorkspaceDialogs'
import { WorkspaceSwitcher } from '@/components/layout/WorkspaceSwitcher'
import { ChangelogDialog } from '@/components/changelog/ChangelogDialog'
import { ControlCenter } from '@/components/control-center/ControlCenter'
import { CoworkerDockPublisher } from '@/components/desktop-shell/CoworkerDockPublisher'
import { useChangelogFeed } from '@/components/changelog/useChangelogFeed'
import { useEnsureSandboxSpace } from '@/lib/sandbox/useEnsureSandboxSpace'
import { useAgentHealthSync } from '@/hooks/useAgentHealthSync'
import { useAgentSchedulesSync } from '@/hooks/useAgentSchedulesSync'
import { useCoworkerPreviewsSync } from '@/hooks/useCoworkerPreviewsSync'
import { useNotificationsRealtime } from '@/hooks/useNotificationsRealtime'
import { useSessionsRealtime } from '@/hooks/useSessionsRealtime'
import { useSpaceAccessSync } from '@/hooks/useSpaceAccessSync'
import { useSpacesRealtime } from '@/hooks/useSpacesRealtime'
import { useUnseenRunsSync } from '@/hooks/useUnseenRunsSync'
import { useMentionsSync } from '@/hooks/useMentionsSync'
import { useAccountStore } from '@/stores/account.store'
import { useAppBootStore } from '@/stores/app-boot.store'
import { useBillingStore } from '@/stores/billing.store'
import { settleLifetimeMachineCheckoutAction } from '@/ee/actions/billing.actions'
import { MACHINE_CHECKOUT_PARAM } from '@/ee/lib/billing/lifetime-addons'
import { useBoardStore } from '@/stores/board.store'
import { useCreatorStore } from '@/stores/creator.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useAgentsRealtime } from '@/supabase/useAgentsRealtime'
import { hasPendingStart, useOnboardingStore } from '@/stores/onboarding.store'
import { useAgentShareStore } from '@/stores/agent-share.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useTemplateFlowStore } from '@/stores/template-flow.store'
import { selectForemanVisible, useForemanStore } from '@/stores/foreman.store'
import { clearSearchParams } from '@/lib/clear-search-params'
import { settleSlotsCheckoutAction } from '@/app/api/_actions/apps.actions'
import { PAID_APP_PARAM, SLOTS_CHECKOUT_PARAM, isAppSlug } from '@/lib/apps/types'
import { usePaidAppsStore } from '@rerun/cloud/apps.client'
import { RECONNECT_PARAM } from '@/lib/engine/ai-sources'
import { lostVaultEntryOf, VAULT_ENTRY_PARAM } from '@/lib/vault/alert'
import { openRunAlert } from '@/lib/notifications/open-run-alert'
import { runAlertOf } from '@/lib/notifications/run-alerts'
import { openConversationFromNotification } from '@/lib/notifications/open-conversation'
import { scriptRoutineSlugOf } from '@/lib/notifications/inbound'
import { createClient } from '@/supabase/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { AGENT_FOCUS_TABS, type AgentFocusTab, type SpacePublic } from '@/lib/board/types'
import { useSearchParams } from 'next/navigation'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'
import { useEffect, useRef, useState } from 'react'
import { ACCOUNT_LINK_ERROR_PARAM, ACCOUNT_LINK_PROVIDER_PARAM, ACCOUNT_PARAM, linkErrorMessage } from '@/lib/auth/link-intent'
import { isOAuthProvider } from '@/lib/auth/oauth-providers'
import { oauthErrorCode, withoutOAuthError } from '@/lib/auth/oauth-error'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'

function clearTemplateParam() {
    clearSearchParams('template')
}

export function HomeContent({ initialSpaces = [], initialWorkspaceId = null }: { initialSpaces?: SpacePublic[]; initialWorkspaceId?: number | null }) {
    const t = useTranslations('layout')
    const tLinkError = useTranslations('account.signIn.linkError')
    const { user, workspace, loading, phoneStep } = useSession()
    const foremanVisible = useForemanStore(selectForemanVisible)
    const foremanFunnel = useForemanStore(state => state.funnel)
    const foremanWaitlisted = useForemanStore(state => state.waitlisted)
    const searchParams = useSearchParams()
    const features = useWorkspaceFeatures()
    const [postPaymentOpen, setPostPaymentOpen] = useState(false)
    const phoneWallOpen = phoneStep === 'pending'
    const templateLinkSlug = useTemplateFlowStore(s => s.linkSlug)
    const shareLinkToken = useAgentShareStore(s => s.token)
    const purchase = useTemplateFlowStore(s => s.purchase)
    const hydrated = useBoardStore(s => s.hydrated)
    const hydrate = useBoardStore(s => s.hydrate)
    const { view } = useWorkspaceView()
    // Under `md` the Simple view is the phone's Home, the coworker's panel opening over it as on the
    // board. Unknown until the window is measured, so neither frame mounts for a frame on the wrong side.
    const phone = useResolvedIsMobile(FOREMAN_COLUMN_QUERY)
    const simple = view === 'simple' && phone === false
    const phoneHome = view === 'simple' && phone === true
    // What is created goes where the frame on screen can show it: on the grid, or into a Box of the list.
    // A workspace that never shows the grid gets its first Box from the server as well.
    const boxesOnlyOf = isManagedWorkspace(workspace) ? (workspace?.id ?? null) : null
    useEffect(() => {
        useBoardStore.getState().setCreationFrame(boxesOnlyOf !== null ? { boxesOnly: boxesOnlyOf } : simple || phoneHome ? 'list' : 'board')
    }, [simple, phoneHome, boxesOnlyOf])
    const selectedAgentWorking = useBoardStore(s =>
        s.selectedAgentId !== null &&
        s.agents.some(a => a.id === s.selectedAgentId && a.status === 'working')
    )

    const hydratedWorkspaceId = useRef<number | null>(null)
    useEffect(() => {
        if (!workspace) return
        if (hydratedWorkspaceId.current === workspace.id) return
        hydratedWorkspaceId.current = workspace.id
        useBoardStore.getState().reset()
        hydrate(workspace.id)
    }, [workspace, hydrate])

    // Back from Stripe with ?billing=success while an agent draft waits (onboarding): offer to
    // start the agent. The param is cleaned so it does not fire again.
    useEffect(() => {
        if (searchParams.get('billing') !== 'success') return
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (hasPendingStart(useOnboardingStore.getState())) setPostPaymentOpen(true)
        clearSearchParams('billing')
    }, [searchParams])

    // The workspace a landing named is pinned by the session once it loads: the URL has done its job.
    useEffect(() => {
        if (loading) return
        clearSearchParams(WORKSPACE_PARAM)
    }, [loading])

    // Back from the Checkout of a lifetime workspace's first slot, or from leaving it: the slot is
    // settled without waiting for the webhook, then the app reopens where the purchase started.
    useEffect(() => {
        const slug = searchParams.get(PAID_APP_PARAM)
        if (!isAppSlug(slug) || loading) return
        const sessionId = searchParams.get(SLOTS_CHECKOUT_PARAM)
        clearSearchParams(PAID_APP_PARAM, SLOTS_CHECKOUT_PARAM)
        void (sessionId ? settleSlotsCheckoutAction(slug, sessionId) : Promise.resolve()).finally(() => usePaidAppsStore.getState().openApp(slug))
    }, [searchParams, loading])

    // Every end-of-access email links here: open billing straight away, once the account is known.
    // Back from the Checkout of a lifetime workspace's first machine size, the size is settled first,
    // without waiting for the webhook, and billing opens on it.
    // The email about a disk filling up links to `billing=storage`, which opens on the storage.
    useEffect(() => {
        const billing = searchParams.get('billing')
        if ((billing !== '1' && billing !== 'storage') || loading || !workspace) return
        const machineSession = searchParams.get(MACHINE_CHECKOUT_PARAM)
        clearSearchParams('billing', MACHINE_CHECKOUT_PARAM)
        if (isManagedWorkspace(workspace)) return
        if (!machineSession) return useBillingStore.getState().openBilling(billing === 'storage' ? 'storage_pack' : undefined, 'email_link')
        void settleLifetimeMachineCheckoutAction(machineSession).finally(() => useBillingStore.getState().openBilling('machine', 'machine_checkout'))
    }, [searchParams, loading, workspace])

    // The email about a connection of the Vault that stopped links here: the Vault opens on it.
    useEffect(() => {
        const entryId = searchParams.get(VAULT_ENTRY_PARAM)
        if (!entryId || loading || !features.vault) return
        useWorkspaceSettingsStore.getState().openVault(entryId)
        clearSearchParams(VAULT_ENTRY_PARAM)
    }, [searchParams, loading, features.vault])

    // The email about an AI account that stopped links here: its sign-in opens straight away.
    useEffect(() => {
        const connectionId = searchParams.get(RECONNECT_PARAM)
        if (!connectionId || loading || !features.aiProviders) return
        useWorkspaceSettingsStore.getState().reconnectAiProvider(connectionId)
        clearSearchParams(RECONNECT_PARAM)
    }, [searchParams, loading, features.aiProviders])

    // Connecting a provider from the account settings leaves the app and comes back here: the
    // settings reopen where they were left, with the reason when the connection was refused.
    useEffect(() => {
        if (searchParams.get(ACCOUNT_PARAM) !== 'sign-in' || loading) return
        const linkError = searchParams.get(ACCOUNT_LINK_ERROR_PARAM)
        const linkProvider = searchParams.get(ACCOUNT_LINK_PROVIDER_PARAM)
        useAccountStore.getState().openAccount('sign-in')
        if (linkError) toast.error(linkErrorMessage(linkError, isOAuthProvider(linkProvider) ? linkProvider : 'google', tLinkError))
        clearSearchParams(ACCOUNT_PARAM, ACCOUNT_LINK_ERROR_PARAM, ACCOUNT_LINK_PROVIDER_PARAM)
    }, [searchParams, loading, tLinkError])

    // A provider sign-in that failed upstream lands here with the error in the URL, where it would
    // otherwise stay for the whole session. Someone signed out is told on the sign-in page; an
    // account already signed in got here through another tab, and has nothing to hear.
    useEffect(() => {
        if (loading) return
        const url = new URL(window.location.href)
        if (!oauthErrorCode(url)) return
        const clean = withoutOAuthError(url)
        window.history.replaceState(null, '', `${clean.pathname}${clean.search}${clean.hash}`)
    }, [searchParams, loading])

    // Back from a creator's Stripe Connect onboarding: Stripe redirects to the home page, so this
    // is where the creator panel reopens on its payouts pane. `connect=refresh` flags an expired
    // link, which the pane consumes to mint a new one right away.
    useEffect(() => {
        if (searchParams.get('creator') !== 'payouts') return
        const store = useCreatorStore.getState()
        store.openCreator({ kind: 'payouts' })
        if (searchParams.get('connect') === 'refresh') store.setConnectRefresh(true)
        clearSearchParams('creator', 'connect')
    }, [searchParams])

    // Trial abandoned from a template's card: nothing was committed, and the parked template has no
    // way back to the screen. Reopen the card where the user left it and unpark, otherwise the
    // entry lingers and makes the board look busy.
    useEffect(() => {
        if (searchParams.get('billing') !== 'cancel') return
        const parked = useOnboardingStore.getState().pendingTemplate
        if (parked?.needsPlacement) {
            useOnboardingStore.getState().clearPendingTemplate()
            useTemplateFlowStore.getState().openLink(parked.slug)
        }
        clearSearchParams('billing')
    }, [searchParams])

    // Back from a paid template's checkout. The slug stays in the URL so the dialog knows what was
    // just bought, and `session_id` opens the fast path: confirm the session without waiting for
    // the webhook. A cancellation returns to the card, where the user left it, rather than to a
    // bare board with a toast.
    const purchaseStarted = useRef(false)
    useEffect(() => {
        const outcome = searchParams.get('purchase')
        if (!outcome || purchaseStarted.current) return
        purchaseStarted.current = true

        const slug = searchParams.get('template')
        const sessionId = searchParams.get('session_id')
        const flow = useTemplateFlowStore.getState()
        // Bought in the middle of the arrival funnel: the column's purchase card is waiting for
        // this return and starts the install, so the card and the manual placement have no part in
        // it.
        if (useOnboardingStore.getState().pendingTemplateLink === slug) {
            if (outcome === 'cancel') toast(t('purchaseCancelled'))
            else if (sessionId) void confirmTemplatePurchaseAction(sessionId)
            clearSearchParams('purchase', 'template', 'session_id')
            return
        }
        if (outcome === 'cancel') {
            toast(t('purchaseCancelled'))
            if (slug) flow.openLink(slug)
        } else if (slug) {
            flow.openPurchase({ slug, sessionId })
        }
        clearSearchParams('purchase', 'template', 'session_id')
    }, [searchParams, t])

    // Template share link `?template=<slug>`: it short-circuits the whole recruiting wizard to show
    // its card alone on screen. The slug goes into the store BEFORE the param is cleaned: it tells
    // the board that an install journey holds the screen, and the slightest window between the two
    // is enough for the library to open on top. The card loads the template itself. The ref guards
    // the effect against remounting.
    //
    // The checkout return also carries `?template=`, hence the guard on `purchase`: without it the
    // two dialogs would stack.
    //
    // While the visitor has no account, the auth wall is alone on screen: the slug is kept aside
    // (persisted, since the return from Google loses the query string) and the effect replays by
    // itself once the session is real.
    //
    // A workspace never onboarded has not seen any explanation of the product yet: the slug stays
    // parked and the Foreman picks it up in its funnel. Onboarding is a fact of the workspace, not
    // of the user: a member invited into a running workspace sees the card at once.
    //
    // With the Foreman, it decides: until the phase is back (`unknown`) the card waits, and it
    // never opens by itself during the funnel. Without that wait, the effect would replay the
    // second save_profile stamps the onboarding and put the card over a conversation in progress.
    const templateLinkStarted = useRef(false)
    useEffect(() => {
        const slug = searchParams.get('template') ?? useOnboardingStore.getState().pendingTemplateLink
        if (!slug || searchParams.has('purchase') || templateLinkStarted.current || !workspace || !user) return
        // The waitlist wall switches the funnel to `companion`, and the card would open over it
        // with its trial button: it stays parked until a load where a machine is free.
        if (foremanWaitlisted || (!workspace.onboarded_at && !workspace.is_sandbox)) {
            useOnboardingStore.getState().setPendingTemplateLink(slug)
            clearTemplateParam()
            return
        }
        if (foremanFunnel !== 'companion') return
        templateLinkStarted.current = true
        useOnboardingStore.getState().clearPendingTemplateLink()
        useTemplateFlowStore.getState().openLink(slug)
        clearTemplateParam()
    }, [searchParams, user, workspace, foremanFunnel, foremanWaitlisted])

    // Agent share link `?share=<token>`: the twin of `?template=`. The token is parked (persisted)
    // until the workspace is ready to install it, and the effect replays then.
    const shareLinkStarted = useRef(false)
    useEffect(() => {
        const token = searchParams.get('share') ?? useOnboardingStore.getState().pendingShareLink
        if (!token || shareLinkStarted.current || !workspace || !user) return
        // The card would have stayed over the waitlist wall with its trial button: close it, the
        // token stays parked for the next load.
        if (foremanWaitlisted) {
            useAgentShareStore.getState().closeLink()
            useOnboardingStore.getState().setPendingShareLink(token)
            clearSearchParams('share')
            return
        }
        // A workspace never onboarded goes through the arrival funnel: the column presents the
        // shared coworker and installs it, the card would duplicate it on top.
        if (!workspace.onboarded_at && !workspace.is_sandbox) {
            useOnboardingStore.getState().setPendingShareLink(token)
            clearSearchParams('share')
            return
        }
        useAgentShareStore.getState().openLink(token)
        shareLinkStarted.current = true
        useOnboardingStore.getState().clearPendingShareLink()
        clearSearchParams('share')
    }, [searchParams, user, workspace, foremanWaitlisted])

    // A lifecycle email points to the agent it talks about. The board must be hydrated first,
    // otherwise the selection targets an id the store does not know yet and nothing opens.
    const agentLinkOpened = useRef(false)
    useEffect(() => {
        const agentId = searchParams.get('agent')
        if (!agentId || agentLinkOpened.current || !hydrated) return
        agentLinkOpened.current = true
        // A link copied from a message of a conversation: that conversation opens on that message.
        const sessionId = searchParams.get(SESSION_LINK_PARAM)
        if (sessionId) {
            useBoardStore.getState().openAgentChat(agentId)
            useBoardStore.getState().setPendingOpenSession({ agentId, sessionId, runId: null, messageId: searchParams.get(MESSAGE_LINK_PARAM) ?? undefined })
            clearSearchParams('agent', SESSION_LINK_PARAM, MESSAGE_LINK_PARAM)
            return
        }
        const tab = searchParams.get('tab')
        useBoardStore.getState().openAgentTab(agentId, AGENT_FOCUS_TABS.includes(tab as AgentFocusTab) ? (tab as AgentFocusTab) : 'chat')
        clearSearchParams('agent', 'tab')
    }, [searchParams, hydrated])

    // A notification email opens the conversation it is about, the same way its toast does. A row
    // the user can no longer read (another workspace, deleted since) leaves the board as it is.
    const notificationLinkOpened = useRef(false)
    useEffect(() => {
        const notificationId = searchParams.get('notification')
        if (!notificationId || notificationLinkOpened.current || !hydrated) return
        notificationLinkOpened.current = true
        const vault = features.vault
        clearSearchParams('notification')
        void selectMaybeSingle(createClient(), 'notifications', ['event', 'agent_id', 'engine_agent_id', 'engine_session_id', 'engine_run_id', 'metadata'] as const, { id: notificationId }).then(({ data }) => {
            if (!data) return
            const lostEntry = lostVaultEntryOf(data)
            if (lostEntry) return vault ? useWorkspaceSettingsStore.getState().openVault(lostEntry.itemId) : undefined
            const runAlert = runAlertOf(data)
            if (runAlert) return openRunAlert(runAlert)
            void openConversationFromNotification({ agentId: data.agent_id, engineAgentId: data.engine_agent_id, engineSessionId: data.engine_session_id, engineRunId: data.engine_run_id, scriptSlug: scriptRoutineSlugOf(data.metadata) })
        })
    }, [searchParams, hydrated, features.vault])

    // The link is consumed: the param must carry nothing anymore, otherwise a refresh (after a
    // successful import as after a cancellation) asks for the import again. One cleanup is not
    // enough, the router commit of a server action can land after it and restore the starting URL,
    // so it is cleaned again every time the param reappears.
    useEffect(() => {
        if (!templateLinkStarted.current || !searchParams.get('template')) return
        clearTemplateParam()
    }, [searchParams])

    // Kickoff parked but never sent (reload or crash during the "Finish setup" wizard, or a
    // previous send that failed): replay it at boot and open the agent's panel on the conversation
    // started. With no localStorage entry, sendPendingKickoff does nothing.
    useEffect(() => {
        if (loading || !workspace || !hydrated) return
        void useBoardStore
            .getState()
            .sendPendingKickoff()
            .then(sent => {
                if (sent) useBoardStore.getState().selectAgent(sent.agentId)
            })
    }, [loading, workspace, hydrated])

    useEffect(() => {
        if (!selectedAgentWorking) return
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            e.preventDefault()
            e.returnValue = ''
        }
        window.addEventListener('beforeunload', handleBeforeUnload)
        return () => window.removeEventListener('beforeunload', handleBeforeUnload)
    }, [selectedAgentWorking])

    // The changelog thread waits until no journey holds the screen (phone wall, onboarding,
    // template or share deep link): its thumbnail does not arrive on top. It tells about Rerun: an
    // organization has none.
    const whiteLabel = isWhiteLabel(useBrand())
    const changelogReady = !whiteLabel && hydrated && !phoneWallOpen && Boolean(workspace?.onboarded_at) && !templateLinkSlug && !shareLinkToken && !purchase
    useChangelogFeed(user?.id, changelogReady)

    useEnsureSandboxSpace()
    useAgentHealthSync(hydrated ? workspace?.id : undefined)
    useAgentSchedulesSync(hydrated ? workspace?.id : undefined)
    useAgentsRealtime(hydrated ? workspace?.id : undefined)
    useSpacesRealtime(hydrated ? workspace?.id : undefined)
    useForemanSurfaceOnFirstBox()
    useSpaceAccessSync(hydrated ? workspace?.id : undefined)
    useSessionsRealtime(hydrated)
    useNotificationsRealtime(hydrated ? workspace?.id : undefined)
    useUnseenRunsSync(hydrated ? workspace?.id : undefined, user?.id)
    useMentionsSync(hydrated ? workspace?.id : undefined, user?.id)
    useCoworkerPreviewsSync(hydrated ? workspace?.id : undefined)

    // The page load names no workspace, so the server prefetched the stored one. A tab pinned
    // elsewhere shows neither those spaces nor an empty board in their place (the recruit
    // placeholder): it keeps the loader until the store holds its own.
    const serverBoardMatchesTab = initialWorkspaceId === workspace?.id
    const boardLoading = loading || (!serverBoardMatchesTab && !hydrated)
    useEffect(() => {
        useAppBootStore.getState().setBoardReady(!boardLoading)
    }, [boardLoading])

    if (boardLoading) return null

    return (
        <div className="flex flex-col h-full bg-background overflow-hidden">
            <main className="@container/board flex-1 relative overflow-hidden">
                {simple ? (
                    <SimpleWorkspace />
                ) : phoneHome ? (
                    <>
                        <SimplePhoneHome />
                        <AgentPanel />
                        <WorkspacePausedBanner />
                    </>
                ) : (
                    <>
                        <BuilderView initialSpaces={serverBoardMatchesTab ? initialSpaces : []} />
                        <WorkspaceSwitcher />
                        <WorkspacePausedBanner />
                    </>
                )}
            </main>
            {/* Outside `<main>` as it is outside the frame: the orb is `fixed`, its place does not
                depend on where it is mounted. Here it stays behind the loading screen. No machine
                outside onboarding, no Foreman. */}
            {foremanVisible && view !== 'simple' && <ForemanDock />}
            {/* The phone wall: it takes over as soon as the account exists, whichever door it was
                born through, and only falls once the number is verified. */}
            <PhoneVerificationDialog open={phoneWallOpen} />
            {/* The capacity wall: same mechanism, for an account created while the engine pool is
                empty. It falls by itself on the next load where a machine is available. */}
            <EngineWaitlistDialog open={foremanWaitlisted} />
            <PostPaymentDialog open={postPaymentOpen} onOpenChange={setPostPaymentOpen} />
            {purchase && <TemplatePurchaseSuccessDialog slug={purchase.slug} sessionId={purchase.sessionId} onOpenChange={open => !open && useTemplateFlowStore.getState().closePurchase()} />}
            {templateLinkSlug && <TemplateDeepLinkDialog slug={templateLinkSlug} />}
            {shareLinkToken && <AgentShareDeepLinkDialog token={shareLinkToken} />}
            <ChangelogDialog />
            <ControlCenter />
            <WorkspaceDialogs />
            {hydrated && <CoworkerDockPublisher />}
        </div>
    )
}
