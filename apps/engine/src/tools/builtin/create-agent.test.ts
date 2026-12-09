import { vi } from 'vitest'

vi.mock('../../runtime/hub.js', () => ({
    ACCOUNT_HUB_TIMEOUT_MS: 180_000,
    callHub: async () => ({}),
    runHubSerially: <T>(task: () => Promise<T>) => task(),
}))

const { describe, expect, it } = await import('vitest')
const { agentConfigSchema } = await import('../../agents/types.js')
const { createAgentTools } = await import('./create-agent.js')

function createAgentDescription(requestApproval: boolean): string {
    const config = agentConfigSchema.parse({ name: 'recruiter', tools: { createAgent: true, requestApproval } })
    const tools = createAgentTools({ agent: { id: 'recruiter', config } } as any)
    return (tools.create_agent as { description: string }).description
}

describe('create_agent', () => {
    it('asks for approval first when the coworker can', () => {
        expect(createAgentDescription(true)).toContain('call request_approval first')
    })

    // Without the card, nobody can approve: it creates only what a person asked for.
    it('never names request_approval when the coworker does not have it', () => {
        const description = createAgentDescription(false)
        expect(description).not.toContain('request_approval')
        expect(description).toContain('create a coworker only when a person asked you for it in this conversation')
    })
})
