import { StepTransition } from '@rerun/ui/steps'
import type { ReactNode } from 'react'

import type { ForemanTabs } from '@/components/foreman/useForemanTabs'
import { PanelSteps } from '@/components/ui/panel-steps'
import { useTabTravel } from '@/hooks/useTabTravel'

// Under its tabs, the conversation picked comes in from the side of its tab, as a coworker's does;
// without tabs it drills from General into a thread and back.
export function ForemanSteps({ stepKey, depth, travel, children }: { stepKey: string; depth: number; travel: ForemanTabs | null; children: ReactNode }) {
    if (travel) return <TabSteps stepKey={stepKey} conversations={travel}>{children}</TabSteps>
    return (
        <PanelSteps stepKey={stepKey} depth={depth}>
            {children}
        </PanelSteps>
    )
}

function TabSteps({ stepKey, conversations, children }: { stepKey: string; conversations: ForemanTabs; children: ReactNode }) {
    const travel = useTabTravel(conversations.tabs, conversations.activeIndex)
    return (
        <StepTransition stepKey={stepKey} direction={travel} className="flex min-h-0 flex-1 flex-col">
            {children}
        </StepTransition>
    )
}
