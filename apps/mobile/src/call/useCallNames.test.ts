import type { InstalledServiceView } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'

import { clearLocalCache, loadCoworkerDetail } from '@/data/local-cache'

import { useCallNames } from './useCallNames'

const mockApps = jest.fn<Promise<InstalledServiceView[]>, []>()

jest.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }))
jest.mock('@/api/coworker', () => ({ fetchInstalledServices: () => mockApps() }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7, name: 'Acme' } } }) }))

const app = (name: string) => ({ name }) as InstalledServiceView

describe('the names the microphone expects on a call', () => {
    beforeEach(() => {
        clearLocalCache()
        mockApps.mockReset()
    })

    it('starts on the apps the phone kept, then follows the hub', async () => {
        await loadCoworkerDetail(7, 'scout-id', 'apps', async () => [app('Folk')])
        let answer: (apps: InstalledServiceView[]) => void = () => {}
        mockApps.mockReturnValue(new Promise(resolve => (answer = resolve)))

        const { result } = await renderHook(() => useCallNames('scout-id'))
        expect(result.current).toEqual(['Rerun', 'Folk'])

        await act(async () => answer([app('Linear')]))
        expect(result.current).toEqual(['Rerun', 'Linear'])
    })

    it('goes on with the product alone when the hub does not answer', async () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        mockApps.mockRejectedValue(new Error('offline'))

        const { result } = await renderHook(() => useCallNames('scout-id'))
        await act(async () => {})
        expect(result.current).toEqual(['Rerun'])
        expect(warn).toHaveBeenCalledTimes(1)
        warn.mockRestore()
    })
})
