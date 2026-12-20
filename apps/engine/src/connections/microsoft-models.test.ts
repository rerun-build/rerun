import { describe, expect, it, vi } from 'vitest'
import type { TurnResult } from '../agents/microsoft/chathub.js'

const answers = new Map<string, Partial<TurnResult> | Error>()

vi.mock('../agents/microsoft/chathub.js', async original => ({
    ...(await original<typeof import('../agents/microsoft/chathub.js')>()),
    chathubTurn: vi.fn(async (_conversation: unknown, request: { tone: string }) => {
        const answer = answers.get(request.tone) ?? { result: { value: 'Success' }, text: 'OK' }
        if (answer instanceof Error) throw answer
        return { text: '', contentOrigin: null, messageType: null, result: null, throttling: null, firstTokenMs: null, totalMs: 1, ...answer }
    }),
}))

const { probeCopilotModels } = await import('./microsoft-models.js')

describe('the models a Copilot licence serves', () => {
    it('leaves out only the models the licence refuses: a probe that failed keeps its model', async () => {
        answers.set('Claude_Opus', { result: { value: 'InternalError', errorCode: 'LlmDependencyForbidden' } })
        answers.set('Gpt_5_5_Chat', new Error('Microsoft 365 Copilot sent nothing for 120 s'))
        answers.set('Gpt_62_Chat', { result: { value: 'InternalError', errorCode: 'ServiceUnavailable' } })
        const probe = await probeCopilotModels('token', ['copilot/gpt-5.6-think', 'copilot/gpt-5.5', 'copilot/gpt-6.2', 'copilot/claude-opus'])
        expect(probe).toEqual({ served: ['copilot/gpt-5.6-think', 'copilot/gpt-5.5', 'copilot/gpt-6.2'], throttled: false })
    })

    it('keeps every model not read yet once the account is blocked', async () => {
        answers.clear()
        answers.set('Gpt_5_5_Chat', { result: { value: 'Throttled', errorCode: 'PerUserThrottled' } })
        const probe = await probeCopilotModels('token', ['copilot/gpt-5.6-think', 'copilot/gpt-5.5', 'copilot/claude-opus'])
        expect(probe).toEqual({ served: ['copilot/gpt-5.6-think', 'copilot/gpt-5.5', 'copilot/claude-opus'], throttled: true })
    })
})
