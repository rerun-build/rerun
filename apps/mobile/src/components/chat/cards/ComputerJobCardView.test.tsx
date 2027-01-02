import type { ComputerJobView } from '@rerun/contracts'
import mobileCards from '@rerun/i18n/messages/en/mobileCards.json'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { IntlProvider } from 'use-intl'

import { ApiError } from '@/api/client'
import { ComputerJobCardView } from '@/components/chat/cards/ComputerJobCardView'

const mockCaller = { accessToken: 't', workspaceId: 7 }
const mockRead = jest.fn<Promise<ComputerJobView>, unknown[]>()
const mockStop = jest.fn(async (..._args: unknown[]) => {})
const mockTerminal: { current: { id: string } | null } = { current: null }
const mockOpen = jest.fn()
jest.mock('@/auth/useCaller', () => ({ useCaller: () => mockCaller }))
jest.mock('@/api/computers', () => ({ readComputerJob: (...args: unknown[]) => mockRead(...args), stopComputerJob: (...args: unknown[]) => mockStop(...args) }))
jest.mock('@/data/useMentionComputers', () => ({ useTerminalComputer: () => mockTerminal.current }))
jest.mock('@/terminal/open-terminal', () => ({ openTerminal: (open: unknown) => mockOpen(open) }))

const job = (state: 'running' | 'succeeded'): ComputerJobView => ({ job: { state, startedAt: '2026-12-17T14:00:00.000Z', endedAt: state === 'running' ? null : '2026-12-17T14:02:00.000Z' }, output: 'frame 1\nframe 2\n', gone: false })

async function show() {
    await render(
        <IntlProvider locale="en" messages={{ mobileCards } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <ComputerJobCardView started={{ computer: 'studio-pc', jobId: 'job-1', command: 'render.sh --all', label: 'Render' }} />
        </IntlProvider>,
    )
    await tick(0)
}
const tick = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))

describe('the card of a job on a computer', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.clearAllMocks()
        mockTerminal.current = null
    })
    afterEach(() => jest.useRealTimers())

    it('follows the job until it ends, then reads it no more', async () => {
        mockRead.mockResolvedValue(job('running'))
        await show()
        expect(screen.getByText('Running')).toBeTruthy()
        expect(screen.getByText('frame 1\nframe 2')).toBeTruthy()
        mockRead.mockResolvedValue(job('succeeded'))
        await tick(5_000)
        expect(screen.getByText('Done')).toBeTruthy()
        expect(screen.queryByText('Stop')).toBeNull()
        mockRead.mockClear()
        await tick(60_000)
        expect(mockRead).not.toHaveBeenCalled()
    })

    it('keeps what was read while the computer is offline', async () => {
        mockRead.mockResolvedValue(job('running'))
        await show()
        mockRead.mockResolvedValue({ job: null, output: '', gone: false })
        await tick(5_000)
        expect(screen.getByText('Computer offline')).toBeTruthy()
        expect(screen.getByText('frame 1\nframe 2')).toBeTruthy()
    })

    it('asks no more once it was refused, and again after a failure that may pass', async () => {
        mockRead.mockRejectedValue(new ApiError(503, 'Unavailable'))
        await show()
        await tick(5_000)
        expect(mockRead).toHaveBeenCalledTimes(2)
        mockRead.mockRejectedValue(new ApiError(403, 'Not allowed'))
        await tick(5_000)
        expect(screen.getByText('Unavailable')).toBeTruthy()
        mockRead.mockClear()
        await tick(60_000)
        expect(mockRead).not.toHaveBeenCalled()
    })

    it('shows no button before the state of the job is known', async () => {
        mockTerminal.current = { id: 'c1' }
        mockRead.mockReturnValue(new Promise(() => {}))
        await show()
        expect(screen.queryByText('Terminal')).toBeNull()
        expect(screen.queryByText('Stop')).toBeNull()
    })

    it('opens the terminal on the job only for who may, and stops it', async () => {
        mockRead.mockResolvedValue(job('running'))
        await show()
        expect(screen.queryByText('Terminal')).toBeNull()
        fireEvent.press(screen.getByText('Stop'))
        await tick(0)
        expect(mockStop).toHaveBeenCalled()
        mockTerminal.current = { id: 'c1' }
        await show()
        fireEvent.press(screen.getByText('Terminal'))
        expect(mockOpen).toHaveBeenCalledWith({ target: { kind: 'computer', computerId: 'c1', jobId: 'job-1' }, title: 'Render' })
    })
})
