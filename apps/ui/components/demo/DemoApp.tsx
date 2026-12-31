'use client'

import { FULL_ACCESS, RERUN_BRAND } from '@rerun/contracts'
import type { Session } from '@supabase/supabase-js'
import { useSearchParams } from 'next/navigation'
import { useEffect } from 'react'

import { CoworkerLooks } from '@/components/agent/CoworkerLooks'
import { WorkspaceBrandProvider } from '@/components/brand/WorkspaceBrandProvider'
import { BoardChatSplit } from '@/components/layout/BoardChatSplit'
import { FeatureFlagsProvider } from '@/components/layout/FeatureFlagsProvider'
import { HomeContent } from '@/components/layout/HomeContent'
import { WorkspaceFeaturesContext } from '@/components/workspace/workspace-features'
import { WorkspaceViewProvider } from '@/components/workspace-view/WorkspaceViewProvider'
import { installDemoBackend } from '@/lib/demo/backend'
import { tellSite } from '@/lib/demo/site-frame'
import { useFrameTheme } from '@/lib/frame-theme'
import { legacyPermissions } from '@/lib/auth/role-permissions'
import { isSettingsPage, settingsScopeOf, type SettingsPage } from '@/lib/settings/panels'
import { useAgentPresetStore } from '@/stores/agent-preset.store'
import { useBoardStore } from '@/stores/board.store'
import { useSettingsStore } from '@/stores/settings.store'
import { useSimpleDetailsStore } from '@/stores/simple-details.store'
import { SessionFixture, type SessionContextValue } from '@/supabase/session/SessionProvider'

import { NORTHWIND_BACKEND } from './northwind-backend'
import { AGENTS, USER, USER_EMAIL, USER_ID, USER_NAME, WORKSPACE } from './northwind'
import { DemoTour } from './tour/DemoTour'

installDemoBackend(NORTHWIND_BACKEND)
useAgentPresetStore.setState({ presets: Object.fromEntries(AGENTS.map(agent => [agent.id, 'full' as const])) })

// The coworker the site points at: the one waiting for an approval.
const FEATURED = AGENTS.find(agent => agent.name === 'B2B Sales Rep') ?? AGENTS[0]

// What the demo leaves out: the coworker's computer (its thumbnail reaches the machine), what
// creates or deletes a coworker, and Billing, whose every button sells through Stripe.
const DEMO_FEATURES = { ...FULL_ACCESS, billing: false, computer: false, createCoworkers: false }

const SESSION = {
    access_token: 'demo',
    refresh_token: 'demo',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user: { id: USER_ID, email: USER_EMAIL, aud: 'authenticated', created_at: USER.created_at, app_metadata: {}, user_metadata: { full_name: USER_NAME, name: USER_NAME } },
} as Session

const resolved = async () => {}

const NORTHWIND_SESSION: SessionContextValue = {
    user: USER,
    workspace: WORKSPACE,
    workspaceAnswers: null,
    role: 'admin',
    roleId: null,
    permissions: new Set(legacyPermissions('admin')),
    boxScope: 'all',
    organizationStaff: false,
    memberNotificationPrefs: null,
    workspaces: [WORKSPACE],
    session: SESSION,
    phoneStatus: 'verified',
    phoneNumber: null,
    phonePromptDismissed: true,
    refreshPhoneStatus: resolved,
    loading: false,
    signOut: resolved,
    refreshWorkspace: resolved,
    refreshUser: resolved,
}

const DEFAULT_PAGE = { workspace: 'general', account: 'profile' } as const satisfies Record<string, SettingsPage>

// Runs `attempt` on every change of the page until it says it is done.
function untilDone(attempt: () => boolean): () => void {
    if (attempt()) return () => {}
    const observer = new MutationObserver(() => {
        if (attempt()) observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
}

// The inbox and the Share dialog are the state of the component that opens them: the demo clicks what a
// visitor would (`data-place`), once it shows.
function clickOnceShown(selector: string): () => void {
    return untilDone(() => {
        const target = document.querySelector<HTMLElement>(selector)
        target?.click()
        return target !== null
    })
}

// The site keeps its picture of the app until the coworkers are listed: the frame's own `load` event fires
// seconds before, on a blank page.
function useTellSiteReady(): void {
    useEffect(
        () =>
            untilDone(() => {
                if (!document.body.textContent?.includes(FEATURED.name)) return false
                tellSite({ type: 'site-app-ready' })
                return true
            }),
        [],
    )
}

// Where `?go=` opens the demo, so each section of the site shows its moment: the inbox, a coworker's card
// or its Share dialog, a page of the workspace's settings or of the account (`&page=`).
function useDemoPlace(go: string | null, page: string | null): void {
    useEffect(() => {
        if (go === 'inbox') return clickOnceShown('[data-place="inbox"] button')
        if (go === 'card' || go === 'share') {
            useBoardStore.getState().selectAgent(FEATURED.id)
            useSimpleDetailsStore.getState().setWanted(true)
            if (go === 'share') return clickOnceShown('[data-place="share"]:not(:disabled)')
        }
        if (go === 'workspace' || go === 'account') {
            const asked = isSettingsPage(page) && settingsScopeOf(page) === go ? page : DEFAULT_PAGE[go]
            useSettingsStore.getState().openSettings(asked)
        }
    }, [go, page])
}

export function DemoApp() {
    const params = useSearchParams()
    useFrameTheme(params.get('theme') === 'dark' ? 'dark' : 'light')
    useDemoPlace(params.get('go'), params.get('page'))
    useTellSiteReady()
    return (
        <SessionFixture value={NORTHWIND_SESSION}>
            <WorkspaceBrandProvider initial={RERUN_BRAND}>
                <WorkspaceFeaturesContext.Provider value={DEMO_FEATURES}>
                    <FeatureFlagsProvider apps={{}}>
                        <WorkspaceViewProvider initialView="simple">
                            <CoworkerLooks>
                                <BoardChatSplit initialOpen initialPlacement={null}>
                                    <HomeContent initialWorkspaceId={WORKSPACE.id} />
                                    <DemoTour />
                                </BoardChatSplit>
                            </CoworkerLooks>
                        </WorkspaceViewProvider>
                    </FeatureFlagsProvider>
                </WorkspaceFeaturesContext.Provider>
            </WorkspaceBrandProvider>
        </SessionFixture>
    )
}
