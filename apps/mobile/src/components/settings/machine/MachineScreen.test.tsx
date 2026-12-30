import type { MachineHealthView } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { ApiError } from '@/api/client'
import { cancelMachineRestart, fetchMachineHealth, restartMachine, updateMachine } from '@/api/machine'
import { MachineScreen } from '@/components/settings/machine/MachineScreen'
import { palette } from '@/theme/tokens'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }), useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
let mockManagesMachine = true
jest.mock('@/auth/AuthProvider', () => ({ useCan: () => mockManagesMachine, useAuth: () => ({ session: { access_token: 'token' }, me: { workspace: { id: 7 } } }) }))
jest.mock('@/api/machine', () => ({ fetchMachineHealth: jest.fn(), fetchMachineSaturation: jest.fn(), updateMachine: jest.fn(), restartMachine: jest.fn(), cancelMachineRestart: jest.fn() }))
const mockBiggerMachine = jest.fn()
let mockSellsMachine = true
jest.mock('@/store/useStoreBilling', () => ({ usePurchaseSheet: () => (mockSellsMachine ? mockBiggerMachine : null) }))

const health = (machine: MachineHealthView['machine']): MachineHealthView => ({ alert: null, transition: null, machine })
const usage = { usedMemoryGib: 7.5, memoryGib: 8, cpuShare: 0.2, vcpus: 2 }

beforeEach(() => {
    mockSellsMachine = true
    mockManagesMachine = true
    jest.mocked(updateMachine).mockReset()
    jest.mocked(restartMachine).mockReset().mockResolvedValue(undefined)
    jest.mocked(cancelMachineRestart).mockReset().mockResolvedValue(undefined)
    mockBiggerMachine.mockReset()
})

describe('the machine page of the settings', () => {
    it('shows the state, the specs and how full the machine is, and offers a larger one', async () => {
        jest.mocked(fetchMachineHealth).mockResolvedValue(health({ mood: 'memory', size: 'small', diskGib: 20, usedDiskGib: 9, usage }))
        await render(<MachineScreen />)
        expect(await screen.findByText('Small machine')).toBeTruthy()
        expect(screen.getByText('Memory tight')).toBeTruthy()
        expect(screen.getByText('2 vCPU · 8 GB')).toBeTruthy()
        expect(screen.getByText('45%')).toBeTruthy()
        expect(screen.getByText('94%')).toBeTruthy()
        expect(screen.getByText('Upgrade machine')).toHaveStyle({ color: palette.light.warning })
        await fireEvent.press(screen.getByText('Upgrade machine'))
        expect(mockBiggerMachine).toHaveBeenCalled()
    })

    it('says only the state of a machine away for a while, and sells nothing a plan cannot buy', async () => {
        mockSellsMachine = false
        jest.mocked(fetchMachineHealth).mockResolvedValue(health({ mood: 'updating', size: 'medium', diskGib: 60, usedDiskGib: null, usage: null }))
        await render(<MachineScreen />)
        expect(await screen.findByText('Updating')).toBeTruthy()
        expect(screen.queryByText('Disk')).toBeNull()
        expect(screen.queryByText('Upgrade machine')).toBeNull()
    })

    const behind = (state: 'available' | 'waiting' | 'failed'): MachineHealthView => ({ ...health({ mood: 'running', size: 'small', diskGib: 20, usedDiskGib: 9, usage }), update: { state, version: 'bbb2222' } })
    const answerWith = (button: string) => jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.find(each => each.text === button)?.onPress?.())

    it('restarts the machine on its newer version once confirmed, then says the update is scheduled', async () => {
        jest.mocked(fetchMachineHealth).mockResolvedValue(behind('available'))
        jest.mocked(updateMachine).mockResolvedValue(undefined)
        await render(<MachineScreen />)
        const row = await screen.findByText('Update workspace')

        const alert = answerWith('Cancel')
        await fireEvent.press(row)
        expect(alert).toHaveBeenCalledWith('Update workspace?', expect.stringContaining('restarts for a few seconds'), expect.anything())
        expect(updateMachine).not.toHaveBeenCalled()

        answerWith('Update')
        await act(async () => fireEvent.press(row))
        expect(updateMachine).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 })
        expect(await screen.findByText('Update scheduled')).toBeTruthy()
        expect(screen.queryByText('Update workspace')).toBeNull()
    })

    it('keeps the button and says why when the update could not start', async () => {
        jest.mocked(fetchMachineHealth).mockResolvedValue(behind('failed'))
        jest.mocked(updateMachine).mockRejectedValue(new ApiError(502, 'The update could not start.'))
        await render(<MachineScreen />)
        expect(await screen.findByText("Update didn't finish")).toBeTruthy()
        const alert = answerWith('Update')
        await act(async () => fireEvent.press(screen.getByText('Update workspace')))
        expect(alert).toHaveBeenLastCalledWith('Update workspace', 'The update could not start.')
        expect(screen.getByText('Update workspace')).toBeTruthy()
    })

    it('says nothing of the update to someone who does not manage the machine', async () => {
        mockManagesMachine = false
        jest.mocked(fetchMachineHealth).mockResolvedValue(behind('available'))
        await render(<MachineScreen />)
        expect(await screen.findByText('Small machine')).toBeTruthy()
        expect(screen.queryByText('Update workspace')).toBeNull()
    })

    const restarting = (restart: MachineHealthView['restart']): MachineHealthView => ({ ...health({ mood: 'running', size: 'small', diskGib: 20, usedDiskGib: 9, usage }), restart })
    const caller = { accessToken: 'token', workspaceId: 7 }

    it('restarts a machine at rest once confirmed, and reads it again at once', async () => {
        jest.mocked(fetchMachineHealth).mockResolvedValueOnce(restarting({ waiting: false, working: false })).mockResolvedValue(health({ mood: 'restarting', size: 'small', diskGib: 20, usedDiskGib: 9, usage: null }))
        await render(<MachineScreen />)
        const row = await screen.findByText('Restart machine')
        answerWith('Cancel')
        await fireEvent.press(row)
        expect(restartMachine).not.toHaveBeenCalled()

        answerWith('Restart')
        await act(async () => fireEvent.press(row))
        expect(restartMachine).toHaveBeenCalledWith(caller, 'idle')
        expect(await screen.findByText('Restarting')).toBeTruthy()
        expect(screen.queryByText('Restart machine')).toBeNull()
    })

    it('waits for the work in progress, then restarts now or cancels', async () => {
        jest.mocked(fetchMachineHealth).mockResolvedValueOnce(restarting({ waiting: false, working: true })).mockResolvedValue(restarting({ waiting: true, working: true }))
        await render(<MachineScreen />)
        const alert = answerWith("When it's done")
        await act(async () => fireEvent.press(await screen.findByText('Restart machine')))
        expect(alert).toHaveBeenCalledWith('Restart the machine?', 'Restarting now stops the work in progress.', expect.anything())
        expect(restartMachine).toHaveBeenCalledWith(caller, 'idle')
        expect(await screen.findByText('Restart scheduled')).toBeTruthy()

        answerWith('Restart now')
        await act(async () => fireEvent.press(screen.getByText('Restart now')))
        expect(restartMachine).toHaveBeenLastCalledWith(caller, 'now')

        jest.mocked(fetchMachineHealth).mockResolvedValue(restarting({ waiting: false, working: true }))
        await act(async () => fireEvent.press(screen.getByText('Cancel restart')))
        expect(cancelMachineRestart).toHaveBeenCalledWith(caller)
        expect(await screen.findByText('Restart machine')).toBeTruthy()
    })

    it('says why the machine could not restart', async () => {
        jest.mocked(fetchMachineHealth).mockResolvedValue(restarting({ waiting: false, working: false }))
        jest.mocked(restartMachine).mockRejectedValue(new ApiError(500, 'Failed to restart the workspace machine'))
        await render(<MachineScreen />)
        const alert = answerWith('Restart')
        await act(async () => fireEvent.press(await screen.findByText('Restart machine')))
        expect(alert).toHaveBeenLastCalledWith('Restart machine', 'Failed to restart the workspace machine')

        jest.mocked(restartMachine).mockRejectedValue(new Error('fetch failed: java.net.ConnectException: Failed to connect to localhost/127.0.0.1:3000'))
        await act(async () => fireEvent.press(screen.getByText('Restart machine')))
        expect(alert).toHaveBeenLastCalledWith('Restart machine', 'Try again in a moment.')
    })

    it('offers no restart to someone who does not manage the machine, nor from a hub that knows none', async () => {
        jest.mocked(fetchMachineHealth).mockResolvedValue(behind('available'))
        await render(<MachineScreen />)
        expect(await screen.findByText('Update workspace')).toBeTruthy()
        expect(screen.queryByText('Restart machine')).toBeNull()
        await screen.unmount()

        mockManagesMachine = false
        jest.mocked(fetchMachineHealth).mockResolvedValue(restarting({ waiting: false, working: false }))
        await render(<MachineScreen />)
        expect(await screen.findByText('Small machine')).toBeTruthy()
        expect(screen.queryByText('Restart machine')).toBeNull()
    })
})
