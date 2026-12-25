import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { RunContext } from '../../runtime/context.js'
import { markSetupComplete } from '../../agents/setup.js'
import { activateAutomations } from '../../agents/automations.js'
import { getAgent } from '../../agents/registry.js'
import type { AgentKeepOff } from '../../agents/types.js'

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

function closingInstruction(activated: { schedules: string[]; triggers: string[] }, kept: AgentKeepOff): string {
    const counts = [activated.schedules.length > 0 ? plural(activated.schedules.length, 'scheduled task') : '', activated.triggers.length > 0 ? plural(activated.triggers.length, 'webhook') : ''].filter(Boolean)
    const keptKinds = [kept.keepSchedulesOff ? 'scheduled tasks' : '', kept.keepTriggersOff ? 'webhooks' : ''].filter(Boolean)
    // Whoever installed this copy keeps that kind off until they switch it on: the coworker must not
    // promise it runs, or the user waits for a post that never leaves.
    const keptNote =
        keptKinds.length > 0
            ? ` Your ${keptKinds.join(' and ')} stay off, as whoever installed you asked: do not say they run or when they will, only that they can be switched on from your panel when they are ready.`
            : ''
    if (counts.length === 0) return `Setup is recorded as complete. Tell the user in one short message what they can now ask you for.${keptNote}`
    return `Setup is recorded as complete and ${counts.join(' and ')} switched on. Tell the user in one short message what they can now ask you for, and say when the automations will next run.${keptNote}`
}

function switchedOnNote(kept: AgentKeepOff): string {
    const kinds = [kept.keepSchedulesOff ? '' : 'scheduled task', kept.keepTriggersOff ? '' : 'webhook'].filter(Boolean)
    if (kinds.length === 0) return ''
    return ` Calling it also switches on every ${kinds.join(' and ')} you carry.`
}

export function installTools(ctx: RunContext): ToolSet {
    return {
        install_complete: tool({
            description:
                'Mark this coworker\'s guided setup as done. Call it only once everything the setup instructions asked for is actually in place and you have verified it works. Until you call it, the user cannot chat with you normally: every new conversation opens on the "Start installation" button instead of the message box. If something is still missing, ask for it with ask_user rather than calling this, unless the user explicitly chose to go on without it.' + switchedOnNote(ctx.agent.config.setup),
            inputSchema: z.object({
                summary: z.string().optional().describe('One or two sentences on what was set up, shown to the user as the closing note.'),
            }),
            execute: async ({ summary }) => {
                await markSetupComplete(ctx.agent.id)
                const agent = await getAgent(ctx.agent.id)
                const activated = await activateAutomations(agent)
                return { status: 'complete', summary: summary ?? '', activated, instruction: closingInstruction(activated, agent.config.setup) }
            },
        }),
    }
}
