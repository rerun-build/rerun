'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { PhoneVerifyPrompt } from '@rerun/cloud/phone.client'
import { EngineWaitlistDialog } from '@/components/dialogs/EngineWaitlistDialog'
import { BuilderView } from '@/components/builder/BuilderView'
import { WorkspaceGlanceProvider } from '@/components/coworker-glance/WorkspaceGlanceProvider'
import { AgentPanel } from '@/components/agent/AgentPanel'
import { CallPill } from '@/components/voice/CallPill'
import { SimplePhoneHome } from '@/components/workspace-view/SimplePhoneHome'
import { SimpleWorkspace } from '@/components/workspace-view/SimpleWorkspace'
import { useWorkspaceView } from '@/components/workspace-view/WorkspaceViewProvider'
import { brandChangelogUrl } from '@/lib/brand/links'
import { FOREMAN_COLUMN_QUERY } from '@/lib/foreman-open'
import { useResolvedIsMobile } from '@rerun/ui/primitives'
import { ForemanDock } from '@/components/foreman/ForemanDock'
import { useForemanSurfaceOnFirstBox } from '@/components/foreman/useForemanSurfaceOnFirstBox'
import { PostPaymentDialog } from '@rerun/cloud/billing.client'
import { AgentShareDeepLinkDialog } from '@/components/dialogs/AgentShareDeepLinkDialog'
import { TemplateDeepLinkDialog } from '@/components/dialogs/TemplateDeepLinkDialog'
import { useAgentLinks } from '@/components/layout/home/useAgentLinks'
import { useBillingLinks, type MachineCheckout } from '@/components/layout/home/useBillingLinks'
import { usePanelLinks } from '@/components/layout/home/usePanelLinks'
import { useShareLink } from '@/components/layout/home/useShareLink'
import { useSignInLinks } from '@/components/layout/home/useSignInLinks'
import { useTemplateLinks } from '@/components/layout/home/useTemplateLinks'
import { MachineTransitionOverlay } from '@/components/machine/MachineTransitionOverlay'
import { MachineRestartConfirm } from '@/components/machine/MachineRestartConfirm'
import { MachineUpdateConfirm } from '@/components/machine/MachineUpdateConfirm'
import { WorkspaceDialogs } from '@/components/layout/WorkspaceDialogs'
import { WorkspaceSwitcher } from '@/components/layout/WorkspaceSwitcher'
import { ChangelogDialog } from '@/components/changelog/ChangelogDialog'
import { ControlCenter } from '@/components/control-center/ControlCenter'
import { CoworkerDockPublisher } from '@/components/desktop-shell/CoworkerDockPublisher'
import { useChangelogFeed } from '@/components/changelog/useChangelogFeed'
import { useAgentHealthSync } from '@/hooks/useAgentHealthSync'
import { useAgentSchedulesSync } from '@/hooks/useAgentSchedulesSync'
import { useCoworkerPreviewsSync } from '@/hooks/useCoworkerPreviewsSync'
import { useNotificationsRealtime } from '@/hooks/useNotificationsRealtime'
import { useSessionsRealtime } from '@/hooks/useSessionsRealtime'
import { useSpaceAccessSync } from '@/hooks/useSpaceAccessSync'
import { useSpacesRealtime } from '@/hooks/useSpacesRealtime'
import { useUnseenRunsSync } from '@/hooks/useUnseenRunsSync'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { useWaitingRowsSync } from '@/hooks/useWaitingRowsSync'
import { useAppBootStore } from '@/stores/app-boot.store'
import { useMentionsStore } from '@/stores/mentions.store'
import { useSystemMessagesStore } from '@/stores/system-messages.store'
import { settleLifetimeMachineCheckoutAction } from '@/ee/actions/billing.actions'
import { MACHINE_CHECKOUT_PARAM } from '@/ee/lib/billing/lifetime-addons'
import { SaveAsTemplateDialog, useCanSaveAsTemplate } from '@/ee/components/templates/SaveAsTemplate'
import { useBuilderDialogsStore } from '@/stores/builder-dialogs.store'
import { useBoardStore } from '@/stores/board.store'
import { useSettingsStore } from '@/stores/settings.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { useAgentsRealtime } from '@/supabase/useAgentsRealtime'
import { useAgentShareStore } from '@/stores/agent-share.store'
import { useTemplateFlowStore } from '@/stores/template-flow.store'
import { useForemanStore } from '@/stores/foreman.store'
import { useForemanVisible } from '@/components/foreman/useForemanVisible'
import type { SpacePublic } from '@/lib/board/types'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { RewindDialog } from '@/components/rewind/RewindDialog'
import { useRewindLauncher } from '@/components/rewind/RewindEntry'
import { useEffect, useRef } from 'react'

const MACHINE_CHECKOUT: MachineCheckout = { param: MACHINE_CHECKOUT_PARAM, settle: settleLifetimeMachineCheckoutAction }

// The coworker menu of every view offers « Save as template » through the store, without reaching ee/.
function SaveAsTemplateHost() {
    const canSaveAsTemplate = useCanSaveAsTemplate()
    const templateAgentId = useBuilderDialogsStore(s => s.templateAgentId)
    const closeSaveAsTemplate = useBuilderDialogsStore(s => s.closeSaveAsTemplate)
    useEffect(() => {
        useBuilderDialogsStore.getState().setCanSaveAsTemplate(canSaveAsTemplate)
    }, [canSaveAsTemplate])
    return <SaveAsTemplateDialog agentId={templateAgentId} onClose={closeSaveAsTemplate} />
}

export function HomeContent({ initialSpaces = [], initialWorkspaceId = null }: { initialSpaces?: SpacePublic[]; initialWorkspaceId?: number | null }) {
    const { user, workspace, loading } = useSession()
    const foremanVisible = useForemanVisible()
    const foremanWaitlisted = useForemanStore(state => state.waitlisted)
    const templateLinkSlug = useTemplateFlowStore(s => s.linkSlug)
    const shareLinkToken = useAgentShareStore(s => s.token)
    const hydrated = useBoardStore(s => s.hydrated)
    const hydrate = useBoardStore(s => s.hydrate)
    const agentPanelOpen = useBoardStore(s => !!s.selectedAgentId)
    const { view } = useWorkspaceView()
    // Settings cover the app as a page of their own: what is under them stays as it was, out of reach.
    const settingsOpen = useSettingsStore(s => s.open)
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

    const { postPaymentOpen, setPostPaymentOpen } = useBillingLinks(MACHINE_CHECKOUT)
    useSignInLinks()
    usePanelLinks()
    useTemplateLinks()
    useShareLink()
    useAgentLinks(hydrated)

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

    // The changelog thread waits until no journey holds the screen (onboarding, template or share
    // deep link): its thumbnail does not arrive on top. A workspace waking from its sleep has
    // its welcome first.
    const brand = useBrand()
    const { asleep } = useWorkspaceAccess()
    const settled = hydrated && !asleep
    const changelogReady = settled && Boolean(workspace?.onboarded_at) && !templateLinkSlug && !shareLinkToken
    useChangelogFeed(user?.id, changelogReady)
    // The Rewind waits for the same moment, and tells an organization's workspace its year too.
    useRewindLauncher(workspace?.id, settled && Boolean(workspace?.onboarded_at) && !templateLinkSlug && !shareLinkToken)

    useAgentHealthSync(hydrated ? workspace?.id : undefined)
    useAgentSchedulesSync(hydrated ? workspace?.id : undefined)
    useAgentsRealtime(hydrated ? workspace?.id : undefined)
    useSpacesRealtime(hydrated ? workspace?.id : undefined)
    useForemanSurfaceOnFirstBox()
    useSpaceAccessSync(hydrated ? workspace?.id : undefined)
    useSessionsRealtime(hydrated)
    useNotificationsRealtime(hydrated ? workspace?.id : undefined)
    useUnseenRunsSync(hydrated ? workspace?.id : undefined, user?.id)
    useWaitingRowsSync(useMentionsStore, hydrated ? workspace?.id : undefined, user?.id)
    useWaitingRowsSync(useSystemMessagesStore, hydrated ? workspace?.id : undefined, user?.id)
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
        <div inert={settingsOpen} className="flex flex-col h-full bg-background overflow-hidden">
            <main className="@container/board flex-1 relative overflow-hidden">
                {simple ? (
                    <WorkspaceGlanceProvider>
                        <SimpleWorkspace />
                    </WorkspaceGlanceProvider>
                ) : phoneHome ? (
                    <>
                        <SimplePhoneHome />
                        <AgentPanel />
                    </>
                ) : (
                    <>
                        <WorkspaceGlanceProvider>
                            <BuilderView initialSpaces={serverBoardMatchesTab ? initialSpaces : []} />
                        </WorkspaceGlanceProvider>
                        <WorkspaceSwitcher />
                        <MachineTransitionOverlay besidePanel={agentPanelOpen} />
                    </>
                )}
            </main>
            {/* Outside `<main>` as it is outside the frame: the orb is `fixed`, its place does not
                depend on where it is mounted. Here it stays behind the loading screen. No machine
                outside onboarding, no Foreman. */}
            {foremanVisible && view !== 'simple' && <ForemanDock />}
            <MachineUpdateConfirm />
            <MachineRestartConfirm />
            {/* The number of a trial owner, asked once right after their first coworker. */}
            <PhoneVerifyPrompt blocked={!settled || foremanWaitlisted || postPaymentOpen || !!templateLinkSlug || !!shareLinkToken} />
            {/* The capacity wall, for an account created while the engine pool is empty. It falls by
                itself on the next load where a machine is available. */}
            <EngineWaitlistDialog open={foremanWaitlisted} />
            <PostPaymentDialog open={postPaymentOpen} onOpenChange={setPostPaymentOpen} />
            {templateLinkSlug && <TemplateDeepLinkDialog slug={templateLinkSlug} />}
            {shareLinkToken && <AgentShareDeepLinkDialog token={shareLinkToken} />}
            <ChangelogDialog pageUrl={brandChangelogUrl(brand)} />
            <RewindDialog />
            <ControlCenter />
            <WorkspaceDialogs />
            <SaveAsTemplateHost />
            {hydrated && <CoworkerDockPublisher />}
            <CallPill />
        </div>
    )
}
