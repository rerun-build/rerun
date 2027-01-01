import type { KeptRecording } from './voice-drafts'

const mockFiles = new Map<string, string>()
const mockFull = { current: false }
jest.mock('expo-file-system', () => {
    const pathOf = (parts: unknown[]) => parts.map(part => (typeof part === 'string' ? part : (part as { uri: string }).uri)).join('/')
    return {
        Paths: { document: 'doc' },
        Directory: class {
            uri: string
            constructor(...parts: unknown[]) {
                this.uri = pathOf(parts)
            }
            create() {}
        },
        File: class {
            uri: string
            constructor(...parts: unknown[]) {
                this.uri = pathOf(parts)
            }
            get exists() {
                return mockFiles.has(this.uri)
            }
            textSync() {
                return mockFiles.get(this.uri) ?? ''
            }
            writeSync(text: string) {
                mockFiles.set(this.uri, text)
            }
            moveSync(to: { uri: string }) {
                if (mockFull.current) throw new Error('No space left')
                mockFiles.set(to.uri, mockFiles.get(this.uri) ?? '')
                mockFiles.delete(this.uri)
            }
            delete() {
                mockFiles.delete(this.uri)
            }
        },
    }
})

const recording = (id: string, change: Partial<KeptRecording> = {}): KeptRecording => ({ id, userId: 'u1', workspaceId: 7, conversation: 'agent-1-s1', createdAt: 1, durationMs: 1200, peaks: [0.5], keepsAudio: true, attachments: [], quote: null, ...change })

const relaunch = () => {
    jest.resetModules()
    return jest.requireActual<typeof import('./voice-drafts')>('./voice-drafts')
}

beforeEach(() => {
    mockFiles.clear()
    mockFull.current = false
    mockFiles.set('cache/take.m4a', 'audio')
})

describe('the recordings kept on the phone', () => {
    it('leave the cache at once, and are still there after a relaunch with what was learned', () => {
        const app = relaunch()
        app.keepRecording(recording('a'), 'cache/take.m4a')
        app.updateKeptRecording('a', { transcript: 'send both quotes' })
        expect(mockFiles.has('cache/take.m4a')).toBe(false)
        const relaunched = relaunch()
        expect(relaunched.keptRecordings().kept).toEqual([recording('a', { transcript: 'send both quotes' })])
        expect(mockFiles.get(relaunched.keptAudioUri('a'))).toBe('audio')
    })

    it('go with their audio, for one account only', () => {
        const app = relaunch()
        app.keepRecording(recording('a'), 'cache/take.m4a')
        mockFiles.set('cache/other.m4a', 'other')
        app.keepRecording(recording('b', { userId: 'u2' }), 'cache/other.m4a')
        app.markSending('a', true)
        app.dropKeptRecordings(({ userId }) => userId === 'u1')
        expect(app.keptRecordings().kept.map(({ id }) => id)).toEqual(['b'])
        expect(app.keptRecordings().sending.size).toBe(0)
        expect(mockFiles.has(app.keptAudioUri('a'))).toBe(false)
        expect(mockFiles.has(app.keptAudioUri('b'))).toBe(true)
    })

    it('still play from the cache when the phone has no room for them', () => {
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
        mockFull.current = true
        const app = relaunch()
        app.keepRecording(recording('a'), 'cache/take.m4a')
        expect(app.keptAudioUri('a')).toBe('cache/take.m4a')
        warn.mockRestore()
    })
})
