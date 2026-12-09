import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { RunContext } from '../../runtime/context.js'
import { ACCOUNT_HUB_TIMEOUT_MS, callHub, runHubSerially } from '../../runtime/hub.js'

const ASK_APPROVAL = 'Unless a person asked you for this coworker in this conversation, call request_approval first and create it only once approved.'
const NO_ONE_TO_APPROVE = 'You cannot ask for approval here: create a coworker only when a person asked you for it in this conversation; otherwise say in your reply which coworker you would create and why, and let them ask.'

// The hub creates the coworker as the workspace, behind the same switch, and gives it no more than
// its creator holds.
export function createAgentTools(ctx: RunContext): ToolSet {
    const call = (name: string, args: Record<string, unknown>) => callHub(ctx.agent, name, args, ACCOUNT_HUB_TIMEOUT_MS)
    const approval = ctx.agent.config.tools.requestApproval ? ASK_APPROVAL : NO_ONE_TO_APPROVE
    return {
        list_spaces: tool({
            description: 'List the Boxes of the workspace, with the spaceId create_agent takes. A Box is a rectangle on the board that groups the coworkers of a team, a client or a project. Read-only.',
            inputSchema: z.object({}),
            execute: () => call('list_spaces', {}),
        }),
        create_agent: tool({
            description: `Create a new coworker of the workspace. It appears on the board at once, in the Box you name (your own Box when you leave spaceId out). It gets the capabilities you have, except this one, and runs on the workspace default model. ${approval} Write its soul properly: it is who it is, what it owns and how it works.`,
            inputSchema: z.object({
                name: z.string().min(1).describe('Free display name, e.g. "Content Manager".'),
                description: z.string().optional().describe('One line on its role: what this coworker is for.'),
                soul: z.string().optional().describe('Its system prompt, in markdown: who it is, what it owns, how it works.'),
                spaceId: z.string().optional().describe('The Box it goes to, from list_spaces. Leave it out for your own Box.'),
            }),
            execute: args => runHubSerially(() => call('create_agent', args)),
        }),
    }
}
