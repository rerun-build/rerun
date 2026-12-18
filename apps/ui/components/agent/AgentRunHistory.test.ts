import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const adoptEngineSessionAction = vi.hoisted(() => vi.fn<(agentId: string, engineSessionId: string, title: string) => Promise<string>>())
vi.mock('@/app/api/_actions/session.actions', () => ({ adoptEngineSessionAction }))

const { adoptRunSession } = await import('./AgentRunHistory')

describe('adoptRunSession', () => {
    beforeEach(() => adoptEngineSessionAction.mockReset())

    it("hands back the Chief of Staff's engine session untouched, for its opener to find the member's thread", async () => {
        await expect(adoptRunSession(FOREMAN_AGENT_ID, 'engine-routine', 'Daily brief')).resolves.toBe('engine-routine')
        expect(adoptEngineSessionAction).not.toHaveBeenCalled()
    })

    it("adopts a coworker's run as its conversation row, retrying once", async () => {
        adoptEngineSessionAction.mockRejectedValueOnce(new Error('race')).mockResolvedValueOnce('row-1')

        await expect(adoptRunSession('agent-1', 'engine-run', 'Weekly report')).resolves.toBe('row-1')
        expect(adoptEngineSessionAction).toHaveBeenCalledTimes(2)
        expect(adoptEngineSessionAction).toHaveBeenCalledWith('agent-1', 'engine-run', 'Weekly report')
    })
})
