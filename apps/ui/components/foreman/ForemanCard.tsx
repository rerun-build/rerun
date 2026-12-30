'use client'

import { useCan } from '@/hooks/useCan'
import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { Orb } from '@rerun/ui/foreman'
import { useTranslations } from 'next-intl'
import { type ReactNode, useCallback, useMemo } from 'react'
import { toast } from 'sonner'

import { renameForemanAction } from '@/app/api/_actions/foreman-name.actions'
import { CoworkerEmail } from '@/components/agent/email/CoworkerEmail'
import { AgentCard } from '@/components/agent/sheet/AgentCard'
import { AgentView } from '@/components/agent/sheet/AgentView'
import { WELCOME_ORB_SIZE } from '@/components/foreman/constants'
import { ForemanCheckinsRow, ForemanCheckinsScreen } from '@/components/foreman/ForemanCheckins'
import { openForemanRun } from '@/components/foreman/ForemanRoutines'
import { EditableName } from '@/components/ui/editable-name'
import { PanelSteps } from '@/components/ui/panel-steps'
import { useConnectorServices } from '@/hooks/useConnectorServices'
import { useErrorText } from '@/hooks/useErrorText'
import { useForemanName } from '@/hooks/useForemanName'
import type { AgentViewTab } from '@/lib/board/agent-sheet-views'
import type { IsoAgent } from '@/lib/board/types'
import { useHolidayTheme } from '@/lib/festive/holiday-theme'
import { FOREMAN_NAME_MAX } from '@/lib/foreman/name'
import { cn } from '@/lib/utils'
import { useDesktopStore } from '@/stores/desktop.store'
import { FOREMAN_AGENT_SCREENS, foremanOrbState, selectForemanOpen, useForemanStore } from '@/stores/foreman.store'
import { useSession } from '@/supabase/session/SessionProvider'

// The Chief of Staff installs nothing. Its runs are its members' own conversations: its activity shows
// their sum, never the list.
const WITHOUT_TABS: readonly AgentViewTab[] = ['logs']

const BREADCRUMB_ORB_SIZE = 16

export function useForemanAsAgent(): IsoAgent {
    const name = useTranslations('workspaceView.foreman')('name', useForemanName())
    const workspaceId = useSession().workspace?.id ?? 0
    return useMemo(() => ({ id: FOREMAN_AGENT_ID, kind: 'foreman', name, handle: null, description: null, templateId: null, status: 'idle', position: { col: 0, row: 0 }, workspaceId, spaceId: '', disabledAt: null, disabledReason: null }), [name, workspaceId])
}

/** Who the Chief of Staff is, on its card: its orb, its name (renamed by whoever configures it) and its line. */
export function ForemanIdentity() {
    const t = useTranslations('workspaceView.foreman')
    const foremanName = useForemanName()
    const open = useForemanStore(selectForemanOpen)
    const activity = useForemanStore(state => state.activity)
    const canConfigure = useCan('chiefOfStaff.configure')
    const errorText = useErrorText()
    const santa = useHolidayTheme()

    const rename = async (next: string) => {
        const result = await renameForemanAction(next)
        if (result.ok) useForemanStore.getState().setName(result.name)
        else toast.error(errorText(result))
    }

    return (
        // Santa's hat stands above the orb, which bounces while it works: the card would cut it.
        <div className={cn('flex shrink-0 flex-col items-center px-4 pb-3', santa ? 'pt-9' : 'pt-4')}>
            <Orb size={WELCOME_ORB_SIZE} state={foremanOrbState({ open, activity })} />
            {canConfigure ? (
                <div className="mt-2 flex max-w-full justify-center">
                    <EditableName name={t('name', foremanName)} onRename={next => void rename(next)} label={t('rename')} maxLength={FOREMAN_NAME_MAX} allowEmpty className="text-base leading-tight font-semibold" />
                </div>
            ) : (
                <span className="mt-2 max-w-full truncate text-base leading-tight font-semibold">{t('name', foremanName)}</span>
            )}
            <CoworkerEmail agentId={FOREMAN_AGENT_ID} name={t('name', foremanName)} />
            <span className="text-xs text-muted-foreground">{t('line')}</span>
        </div>
    )
}

/**
 * The Chief of Staff's card: a coworker's card, drawn by the rules of its kind (no share, no delete,
 * its orb), with its check-ins under its rows. `children` is what the card carries at its foot,
 * `onClose` where the close button leads, and `active` false while it is mounted out of sight.
 */
export function ForemanCard({ onClose, active = true, children }: { onClose: () => void; active?: boolean; children?: ReactNode }) {
    const agent = useForemanAsAgent()
    const canConfigure = useCan('chiefOfStaff.configure')
    const screen = useForemanStore(state => state.cardScreen)
    const setScreen = useForemanStore(state => state.setCardScreen)
    const hasAgentScreens = useForemanStore(state => state.hasAgentScreens)
    const working = useForemanStore(state => state.activity !== 'idle')
    const servicesNeedConfig = useConnectorServices(FOREMAN_AGENT_ID).needsConfig
    const openDesktop = useDesktopStore(state => state.openDesktop)

    // A run of one of its routines is a thread of the member who reads it: theirs opens in its chat,
    // another member's stays with them.
    const tRoutines = useTranslations('foreman.routines')
    const openRun = useCallback(
        async (engineSessionId: string, title: string) => {
            if (await openForemanRun(engineSessionId)) onClose()
            else toast.success(tRoutines('started', { name: title }))
        },
        [onClose, tRoutines],
    )

    return (
        <PanelSteps stepKey={screen ?? 'card'} depth={screen ? 1 : 0}>
            {screen === 'checkins' ? (
                <ForemanCheckinsScreen name={agent.name} avatar={<Orb size={BREADCRUMB_ORB_SIZE} paused />} onBack={() => setScreen(null)} onClose={onClose} />
            ) : screen ? (
                <AgentView
                    agent={agent}
                    tab={screen}
                    onTabChange={setScreen}
                    onBack={() => setScreen(null)}
                    onClose={onClose}
                    onOpenSession={(sessionId, title) => void openRun(sessionId, title)}
                    avatar={<Orb size={BREADCRUMB_ORB_SIZE} paused />}
                    withoutTabs={WITHOUT_TABS}
                />
            ) : (
                <AgentCard
                    agent={agent}
                    identity={<ForemanIdentity />}
                    onOpen={tab => setScreen(tab)}
                    onClose={onClose}
                    onOpenComputer={() => openDesktop(FOREMAN_AGENT_ID)}
                    working={working}
                    servicesNeedConfig={servicesNeedConfig}
                    needsMachineReason={null}
                    withoutDestinations={hasAgentScreens ? undefined : FOREMAN_AGENT_SCREENS}
                    extraRows={canConfigure && <ForemanCheckinsRow active={active} onOpen={() => setScreen('checkins')} />}
                >
                    {children}
                </AgentCard>
            )}
        </PanelSteps>
    )
}
