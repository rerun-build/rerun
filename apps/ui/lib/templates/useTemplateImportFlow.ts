'use client'

import { isSubscriptionEntitled } from '@rerun/cloud/billing'
import { useBillingStore } from '@/stores/billing.store'
import { useBoxViewer } from '@/hooks/useBoxAccess'
import { useBoardStore } from '@/stores/board.store'
import { useSession } from '@/supabase/session/SessionProvider'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { track } from '@rerun/analytics/client'
import type { LibraryTemplate } from '@/lib/templates/library'
import type { TemplateKeepOff } from '@rerun/contracts'

// Using a template, from the library as from a shared link. It never installs anything itself: it
// clears the way (right view, plan checked) then hands over to the board, where the user places
// each captured agent by hand. The install fires on the last drop, in board.store.
export function useTemplateImportFlow({ onDone }: { onDone: () => void }) {
    const { workspace } = useSession()
    const openBilling = useBillingStore(s => s.openBilling)
    const requestCreation = useBoardStore(s => s.requestCreation)
    const viewer = useBoxViewer()
    const spaces = useBoardStore(s => s.spaces)

    function run(template: LibraryTemplate, { again = false, keepOff }: { again?: boolean; keepOff?: TemplateKeepOff } = {}) {
        if (!workspace) return

        // Bought from another tab, or paid for again after it lapsed: what is already on the board
        // opens rather than a second copy beside it, unless the user asked for that second copy.
        const installed = again ? undefined : useBoardStore.getState().agents.find(agent => agent.templateId === template.id)
        if (installed) {
            useBoardStore.getState().openAgentChat(installed.id)
            onDone()
            return
        }

        // A workspace that already has a space pays before it places. Without one, the drop on the
        // onboarding placeholder is itself what triggers signup and the paywall, so the gates would
        // only get in the way of the moment we are after.
        const hasSpace = spaces.length > 0
        if (hasSpace) {
            if (!isSubscriptionEntitled(workspace.subscription_status)) {
                if (isManagedWorkspace(workspace)) return
                openBilling(undefined, 'template_link')
                return
            }
            // No gate on the number of agents: the batch installs in full, and what exceeds the plan lands
            // switched off (reportInstall says so). The paywall is earned on clicking a locked agent, not before
            // seeing what the template puts down.
        } else {
            track('first_agent_created', { template: template.slug })
        }

        track('template_link_opened', { slug: template.slug, has_space: hasSpace })
        requestCreation({ kind: 'template', slug: template.slug, title: template.title, agentNames: template.archiveAgentNames, again, keepOff }, viewer)
        onDone()
    }

    return { run }
}
