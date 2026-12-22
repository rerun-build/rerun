import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { render, screen } from '@testing-library/react-native'

import { ForemanRow } from '@/components/home/ForemanRow'

const mockUnseen = new Map<string, number>()
jest.mock('@/data/InboxProvider', () => ({ useUnseenDone: () => mockUnseen }))
jest.mock('@/data/machine-transition', () => ({ useMachineAway: () => null }))
jest.mock('@/components/ui/CoworkerAvatar', () => ({ CoworkerAvatar: () => null }))
jest.mock('@/data/useForemanName', () => ({ useForemanName: () => null, foremanLabel: () => 'Chief of Staff' }))

const row = (running = false) => <ForemanRow last={{ title: 'Morning recap', running } as Parameters<typeof ForemanRow>[0]['last']} onPress={() => {}} />

describe('ForemanRow', () => {
    afterEach(() => mockUnseen.clear())

    it('counts the runs it finished that nobody opened, now that « Needs you » lists them no more', async () => {
        mockUnseen.set(FOREMAN_AGENT_ID, 2)
        await render(row())
        expect(screen.getByText('2')).toBeTruthy()
        expect(screen.getByRole('button').props.accessibilityValue).toEqual({ text: '2 results not opened yet' })
    })

    it('says nothing of them while it runs, nor when none waits', async () => {
        mockUnseen.set(FOREMAN_AGENT_ID, 2)
        await render(row(true))
        expect(screen.queryByText('2')).toBeNull()
        mockUnseen.clear()
        await render(row())
        expect(screen.getByRole('button').props.accessibilityValue?.text).toBeUndefined()
    })
})
