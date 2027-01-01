import { secureStorage } from '@/auth/secure-storage'

const mockStore = new Map<string, string>()
jest.mock('expo-secure-store', () => ({
    getItemAsync: async (key: string) => mockStore.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void mockStore.set(key, value),
    deleteItemAsync: async (key: string) => void mockStore.delete(key),
}))

describe('secureStorage', () => {
    beforeEach(() => mockStore.clear())

    it('keeps a session larger than one Keychain entry across several, and reads it back whole', async () => {
        const session = 'x'.repeat(4000)
        await secureStorage.setItem('session', session)
        expect(mockStore.get('session')).toBe('3')
        expect(await secureStorage.getItem('session')).toBe(session)
    })

    it('reads a session cut short by an interrupted write as signed out', async () => {
        await secureStorage.setItem('session', 'y'.repeat(4000))
        mockStore.delete('session.1')
        expect(await secureStorage.getItem('session')).toBeNull()
    })

    it('leaves no chunk behind once removed', async () => {
        await secureStorage.setItem('session', 'z'.repeat(4000))
        await secureStorage.removeItem('session')
        expect(mockStore.size).toBe(0)
    })

    it('reads a session an older build kept, then writes the next one beside it', async () => {
        mockStore.set('session', '2')
        mockStore.set('session.0', 'old ')
        mockStore.set('session.1', 'build')
        expect(await secureStorage.getItem('session')).toBe('old build')

        await secureStorage.setItem('session', 'n'.repeat(4000))
        expect(await secureStorage.getItem('session')).toBe('n'.repeat(4000))
        expect([...mockStore.keys()].sort()).toEqual(['session', 'session.b.0', 'session.b.1', 'session.b.2'])
    })

    it('keeps one copy only, however many times it is written', async () => {
        for (const length of [4000, 1000, 6000, 10]) {
            await secureStorage.setItem('session', 'x'.repeat(length))
            expect(await secureStorage.getItem('session')).toBe('x'.repeat(length))
            expect(mockStore.size).toBe(1 + Math.ceil(length / 1800))
        }
    })

    it('answers a read asked during a write with the whole new value', async () => {
        await secureStorage.setItem('session', 'a'.repeat(4000))
        const write = secureStorage.setItem('session', 'b'.repeat(4000))
        expect(await secureStorage.getItem('session')).toBe('b'.repeat(4000))
        await write
    })

    it('keeps the last of two writes asked at once', async () => {
        await Promise.all([secureStorage.setItem('session', 'a'.repeat(4000)), secureStorage.setItem('session', 'b'.repeat(2000))])
        expect(await secureStorage.getItem('session')).toBe('b'.repeat(2000))
    })

    it('leaves nothing of a write that was cut short once removed', async () => {
        await secureStorage.setItem('session', 'a'.repeat(4000))
        mockStore.set('session.b.0', 'half')
        mockStore.set('session.b.1', 'written')
        await secureStorage.removeItem('session')
        expect(mockStore.size).toBe(0)
    })
})
