import type { AgentSharePlan } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'

import { ApiError } from '@/api/client'
import { planCoworkerCopy } from '@/api/coworker-copy'
import { useTeamCopyPlans } from '@/components/share/useTeamCopyPlans'

jest.mock('@/api/coworker-copy', () => ({ planCoworkerCopy: jest.fn() }))

const plan = jest.mocked(planCoworkerCopy)
const CALLER = { accessToken: 't', workspaceId: 7 }
const TEAM = ['a', 'b', 'c', 'd', 'e', 'f']
const EMPTY = { count: 0, bytes: 0 }
const PLAN: AgentSharePlan = { agentName: 'Scout', contents: { memories: EMPTY, database: EMPTY, files: EMPTY }, warnings: [], envKeyCount: 0, mcpAuthCount: 0, calls: [] }

const opened = (ids: string[], onRefused: () => void) => renderHook(() => useTeamCopyPlans(CALLER, ids, onRefused))

beforeEach(() => plan.mockReset())

describe('the plans of the coworkers picked for one link', () => {
    it('says once that they cannot be shared, and asks for no other plan', async () => {
        plan.mockRejectedValue(new ApiError(403, 'refused'))
        const onRefused = jest.fn()

        await opened(TEAM, onRefused)
        await act(async () => {})

        expect(onRefused).toHaveBeenCalledTimes(1)
        expect(plan.mock.calls.length).toBeLessThan(TEAM.length)
    })

    it('says nothing once the sheet is closed', async () => {
        let refuse: (error: Error) => void = () => {}
        plan.mockReturnValue(new Promise((_resolve, reject) => (refuse = reject)))
        const onRefused = jest.fn()

        const { unmount } = await opened(['a'], onRefused)
        await unmount()
        await act(async () => refuse(new ApiError(403, 'refused')))

        expect(onRefused).not.toHaveBeenCalled()
    })

    it('reads again a plan that could not be read', async () => {
        plan.mockRejectedValueOnce(new ApiError(500, 'down')).mockResolvedValue(PLAN)
        const onRefused = jest.fn()

        const { result } = await opened(['a'], onRefused)
        await act(async () => {})
        expect(result.current).toMatchObject({ ready: false, failed: true })

        await act(async () => result.current.retry())
        expect(result.current).toMatchObject({ ready: true, failed: false })
        expect(onRefused).not.toHaveBeenCalled()
    })
})
