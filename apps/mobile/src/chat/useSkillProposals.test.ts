import { setBestEffortReporter } from '@rerun/contracts'
import { renderHook, waitFor } from '@testing-library/react-native'

import { fetchSkillProposals } from '@/api/chat'

import { useSkillProposals } from './useSkillProposals'

const mockAuth = { session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => mockAuth }))
jest.mock('@/api/chat', () => ({ fetchSkillProposals: jest.fn(), decideSkillProposal: jest.fn() }))

afterEach(() => setBestEffortReporter(null))

describe('useSkillProposals', () => {
    it('reports proposals that fail to load instead of losing the failure', async () => {
        const reporter = jest.fn()
        setBestEffortReporter(reporter)
        const failure = new Error('hub unreachable')
        jest.mocked(fetchSkillProposals).mockRejectedValue(failure)

        const { result } = await renderHook(() => useSkillProposals('session-1', false))

        await waitFor(() => expect(reporter).toHaveBeenCalledWith(failure, 'mobile.skillProposals.load', undefined))
        expect(result.current.pinned).toEqual([])
    })
})
