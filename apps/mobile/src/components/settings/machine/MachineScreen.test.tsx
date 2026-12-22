import type { MachineHealthView } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'

import { fetchMachineHealth } from '@/api/machine'
import { MachineScreen } from '@/components/settings/machine/MachineScreen'
import { palette } from '@/theme/tokens'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }), useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 'token' }, me: { workspace: { id: 7 } } }) }))
jest.mock('@/api/machine', () => ({ fetchMachineHealth: jest.fn(), fetchMachineSaturation: jest.fn() }))
const mockBiggerMachine = jest.fn()
let mockSellsMachine = true
jest.mock('@/store/useStoreBilling', () => ({ usePurchaseSheet: () => (mockSellsMachine ? mockBiggerMachine : null) }))

const health = (machine: MachineHealthView['machine']): MachineHealthView => ({ alert: null, transition: null, machine })
const usage = { usedMemoryGib: 7.5, memoryGib: 8, cpuShare: 0.2, vcpus: 2 }

beforeEach(() => {
    mockSellsMachine = true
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
})
