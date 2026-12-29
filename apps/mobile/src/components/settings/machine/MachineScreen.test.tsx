import type { MachineHealthView } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { fetchMachineHealth, updateMachine } from '@/api/machine'
import { MachineScreen } from '@/components/settings/machine/MachineScreen'
import { palette } from '@/theme/tokens'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }), useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
let mockManagesMachine = true
jest.mock('@/auth/AuthProvider', () => ({ useCan: () => mockManagesMachine, useAuth: () => ({ session: { access_token: 'token' }, me: { workspace: { id: 7 } } }) }))
jest.mock('@/api/machine', () => ({ fetchMachineHealth: jest.fn(), fetchMachineSaturation: jest.fn(), updateMachine: jest.fn() }))
const mockBiggerMachine = jest.fn()
let mockSellsMachine = true
jest.mock('@/store/useStoreBilling', () => ({ usePurchaseSheet: () => (mockSellsMachine ? mockBiggerMachine : null) }))

const health = (machine: MachineHealthView['machine']): MachineHealthView => ({ alert: null, transition: null, machine })
const usage = { usedMemoryGib: 7.5, memoryGib: 8, cpuShare: 0.2, vcpus: 2 }

beforeEach(() => {
    mockSellsMachine = true
    mockManagesMachine = true
    jest.mocked(updateMachine).mockReset()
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
        jest.mocked(updateMachine).mockRejectedValue(new Error('The update could not start.'))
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
})
