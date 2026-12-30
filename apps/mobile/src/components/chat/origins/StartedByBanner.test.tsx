import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'

import { StartedByBanner } from './StartedByBanner'

const mockFace = jest.fn((_: unknown) => null)
jest.mock('@/components/ui/CoworkerFace', () => ({ CoworkerFace: (props: unknown) => mockFace(props) }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

beforeEach(() => mockFace.mockClear())

describe('StartedByBanner', () => {
    it('names the coworker that opened the conversation, beside its face', async () => {
        await render(<StartedByBanner startedBy={{ agentId: 'agent-2', name: 'Rerun Partnership' }} />)
        expect(screen.getByText(/This session was started by/)).toBeTruthy()
        expect(screen.getByText('Rerun Partnership')).toBeTruthy()
        expect(mockFace.mock.calls[0][0]).toMatchObject({ coworker: { id: 'agent-2', kind: 'coworker' } })
    })

    it('draws the Chief of Staff as its orb', async () => {
        await render(<StartedByBanner startedBy={{ agentId: FOREMAN_AGENT_ID, name: 'Maya' }} />)
        expect(mockFace.mock.calls[0][0]).toMatchObject({ coworker: { kind: 'foreman' } })
    })

    it('centres the sentence between the waves, on the two lines a long name takes', async () => {
        await render(<StartedByBanner startedBy={{ agentId: 'agent-2', name: 'Partnership Development and Enrichment' }} />)
        const sentence = screen.getByText(/This session was started by/)
        expect(sentence.props.numberOfLines).toBe(2)
        expect(sentence).toHaveStyle({ textAlign: 'center' })
    })

    it('keeps the face against a sentence that breaks, over the blank a centred text leaves beside it', async () => {
        mockFace.mockImplementation((() => <Text testID="face" />) as never)
        await render(<StartedByBanner startedBy={{ agentId: 'agent-2', name: 'Partnership Development and Enrichment' }} />)
        const lines = (...starts: number[]) => fireEvent(screen.getByText(/This session was started by/), 'textLayout', { nativeEvent: { lines: starts.map(x => ({ x })) } })
        await lines(38, 70)
        expect(screen.getByTestId('face').parent).toHaveStyle({ transform: [{ translateX: 38 }] })
        await lines(0)
        expect(screen.getByTestId('face').parent).toHaveStyle({ transform: [{ translateX: 0 }] })
        mockFace.mockImplementation(() => null)
    })

    it('keeps the line without a face when the coworker is gone', async () => {
        await render(<StartedByBanner startedBy={{ agentId: null, name: 'another coworker' }} />)
        expect(screen.getByText('another coworker')).toBeTruthy()
        expect(mockFace).not.toHaveBeenCalled()
    })
})
