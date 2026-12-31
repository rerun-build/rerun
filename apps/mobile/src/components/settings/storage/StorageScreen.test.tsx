import type { MachineStorageView } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { fetchMachineStorage, freeMachineStorage } from '@/api/storage'
import { StorageScreen } from '@/components/settings/storage/StorageScreen'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }), useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 'token' }, me: { workspace: { id: 7 } } }) }))
jest.mock('@/api/storage', () => ({ fetchMachineStorage: jest.fn(), freeMachineStorage: jest.fn() }))
const mockMoreStorage = jest.fn()
let mockSellsStorage = false
jest.mock('@/store/useStoreBilling', () => ({ usePurchaseSheet: () => (mockSellsStorage ? mockMoreStorage : null) }))
jest.mock('@/components/ui/SegmentedControl', () => {
    const { Pressable, Text, View } = jest.requireActual('react-native')
    return {
        SegmentedControl: ({ options, onChange }: { options: { value: string; label: string }[]; onChange: (value: string) => void }) => (
            <View>
                {options.map(option => (
                    <Pressable key={option.value} onPress={() => onChange(option.value)}>
                        <Text>{option.label}</Text>
                    </Pressable>
                ))}
            </View>
        ),
    }
})
jest.mock('@/components/ui/CoworkerAvatar', () => ({ CoworkerAvatar: () => null }))

const GB = 1024 ** 3
const MB = 1024 ** 2

const view = (canFree: boolean): MachineStorageView => ({
    state: 'ready',
    measuring: false,
    canFree,
    addStorage: null,
    storage: {
        diskBytes: 20 * GB,
        usedBytes: 17 * GB,
        measuredAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        places: [
            { id: 'coworker:scout', kind: 'coworker', bytes: 4 * GB, grewBytes: 900 * MB, coworker: { id: 'scout', name: 'Sales Scout' }, parts: [{ part: 'files', bytes: 3 * GB }], largest: [{ path: 'workspace/exports/leads.csv', bytes: 2 * GB, modifiedAt: new Date().toISOString(), folder: false, action: 'delete', ref: { root: 'agent', agentId: 'scout', path: 'exports/leads.csv' } }], clearable: false },
            { id: 'caches', kind: 'caches', bytes: 3 * GB, grewBytes: 0, largest: [], clearable: true },
            { id: 'system', kind: 'system', bytes: 10 * GB, grewBytes: 0, largest: [], clearable: false },
        ],
    },
})

// Hermes has neither: the screen must read without them, as on a phone (RER-992).
const HERMES_MISSING = ['RelativeTimeFormat', 'ListFormat', 'DisplayNames', 'Segmenter'] as const
const saved = Object.fromEntries(HERMES_MISSING.map(name => [name, (Intl as Record<string, unknown>)[name]]))

describe('the Storage screen of the app', () => {
    beforeAll(() => HERMES_MISSING.forEach(name => delete (Intl as Record<string, unknown>)[name]))
    afterAll(() => Object.assign(Intl, saved))
    beforeEach(() => {
        jest.mocked(fetchMachineStorage).mockReset()
        jest.mocked(freeMachineStorage).mockReset()
        mockSellsStorage = false
    })

    it('says how full the disk is, when it was measured and what fills it', async () => {
        jest.mocked(fetchMachineStorage).mockResolvedValue(view(true))
        await render(<StorageScreen />)
        expect(await screen.findByText(/17\.0 GB/)).toBeTruthy()
        expect(screen.getByText(/Measured 5m/)).toBeTruthy()
        expect(screen.getByText('What fills the disk')).toBeTruthy()
        expect(screen.getByText('Free 3.0 GB now')).toBeTruthy()
    })

    it('sets what the coworkers left in the home apart from the system, to read only', async () => {
        const base = view(true)
        const places = [
            ...base.storage!.places.filter(place => place.kind !== 'system'),
            { id: 'home', kind: 'home' as const, bytes: 6 * GB, grewBytes: 0, largest: [{ path: '~/.local/torch/', bytes: 2 * GB, modifiedAt: new Date().toISOString(), folder: true, action: null, ref: null }], clearable: false },
            { id: 'system', kind: 'system' as const, bytes: 4 * GB, grewBytes: 0, largest: [], clearable: false, rerunBytes: 1 * GB },
        ]
        jest.mocked(fetchMachineStorage).mockResolvedValue({ ...base, storage: { ...base.storage!, places } })
        await render(<StorageScreen />)
        expect(await screen.findByText('Operating system 3.0 GB · Rerun 1.0 GB')).toBeTruthy()
        await fireEvent.press(screen.getByText('Added by your coworkers outside their own folders'))
        expect(screen.getByText('torch/')).toBeTruthy()
        expect(screen.queryByLabelText(/^Delete torch/)).toBeNull()
    })

    it('says what the system holds where the machine does not tell the home apart', async () => {
        jest.mocked(fetchMachineStorage).mockResolvedValue(view(true))
        await render(<StorageScreen />)
        expect(await screen.findByText('Operating system, Rerun and installed programs')).toBeTruthy()
    })

    it('asks before clearing the caches, then frees them', async () => {
        jest.mocked(fetchMachineStorage).mockResolvedValue(view(true))
        jest.mocked(freeMachineStorage).mockResolvedValue(view(true))
        const alert = jest.spyOn(Alert, 'alert')
        await render(<StorageScreen />)
        await fireEvent.press(await screen.findByText('Clear'))
        expect(alert).toHaveBeenCalledWith('Clear Caches?', expect.stringContaining('3.0 GB'), expect.any(Array))
        const buttons = alert.mock.calls[0]![2]!
        await buttons.find(button => button.style === 'destructive')!.onPress!()
        expect(freeMachineStorage).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, [{ root: 'caches' }])
    })

    it('keeps a deleted file off the screen while the machine measures again', async () => {
        jest.mocked(fetchMachineStorage).mockResolvedValue(view(true))
        jest.mocked(freeMachineStorage).mockResolvedValue({ ...view(true), measuring: true })
        const alert = jest.spyOn(Alert, 'alert')
        await render(<StorageScreen />)
        await fireEvent.press(await screen.findByText('Largest files'))
        await fireEvent.press(screen.getByLabelText('Delete leads.csv'))
        await alert.mock.calls.at(-1)![2]!.find(button => button.style === 'destructive')!.onPress!()
        expect(freeMachineStorage).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, [{ root: 'agent', agentId: 'scout', path: 'exports/leads.csv' }])
        expect(await screen.findByText('Nothing large here')).toBeTruthy()
        expect(screen.queryByText('leads.csv')).toBeNull()
    })

    it('lists the largest files, and leaves a member nothing to delete', async () => {
        jest.mocked(fetchMachineStorage).mockResolvedValue(view(false))
        await render(<StorageScreen />)
        expect(await screen.findByText('Only an admin of the workspace can free space.')).toBeTruthy()
        await fireEvent.press(screen.getByText('Largest files'))
        expect(screen.getByText('leads.csv')).toBeTruthy()
        expect(screen.getByLabelText('Delete leads.csv')).toBeDisabled()
    })

    it('sells no bigger disk where the store does not sell it here', async () => {
        jest.mocked(fetchMachineStorage).mockResolvedValue(view(true))
        await render(<StorageScreen />)
        expect(await screen.findByText(/17\.0 GB/)).toBeTruthy()
        expect(screen.queryByText('More storage')).toBeNull()
    })

    it('opens the storage sheet of the store where it sells it', async () => {
        mockSellsStorage = true
        jest.mocked(fetchMachineStorage).mockResolvedValue(view(true))
        await render(<StorageScreen />)
        await fireEvent.press(await screen.findByText('More storage'))
        expect(mockMoreStorage).toHaveBeenCalled()
    })
})
