'use server'

import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { declaredAgentName } from '@rerun/ui/new-agent/declared-agent-name'
import { fallbackAgentName } from '@rerun/ui/new-agent/fallback-agent-name'
import { generateAgentName } from '@/lib/ai/generate-agent-name'

// The prompt typed in the landing hero's composer arrives without a name, and the name is what
// shows on the board before the agent has said a word.
export async function nameAgentFromPromptAction(task: string): Promise<string> {
    const trimmed = task.trim().slice(0, 500)
    if (!trimmed) return 'New coworker'
    const declared = declaredAgentName(trimmed)
    if (declared) return declared
    try {
        const workspaceId = await requireWorkspaceId()
        return (await generateAgentName(trimmed, await workspaceAiRegion(workspaceId))) || fallbackAgentName(trimmed)
    } catch {
        return fallbackAgentName(trimmed)
    }
}
