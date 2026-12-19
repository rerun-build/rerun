import { AppearancePage } from '@/components/settings/appearance/AppearancePage'
import { foremanLabel, useForemanName } from '@/data/useForemanName'
import { useWorkspaceAgents } from '@/data/useWorkspaceAgents'

// The preview talks to the first coworker of the workspace, or to the Chief of Staff when there is none.
export default function AppearanceSettings() {
    const agent = useWorkspaceAgents()?.[0]
    const foremanName = foremanLabel(useForemanName())
    const coworker = agent ? { id: agent.id, kind: 'coworker' as const, name: agent.name, status: 'idle' as const } : { id: 'foreman', kind: 'foreman' as const, name: foremanName, status: 'idle' as const }
    return <AppearancePage coworker={coworker} />
}
