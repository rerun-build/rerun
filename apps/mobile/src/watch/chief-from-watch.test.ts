import type { UIMessageChunk } from 'ai'

import { backgroundCaller } from '@/notifications/background-caller'

import { forgetChiefExchanges, readChiefExchange } from './chief-exchange'
import { askChiefFromWatch, CHIEF_REPLY_MAX_CHARS, streamedReply, shortReply } from './chief-from-watch'

const mockSendMessages = jest.fn()
const mockFiles = new Map<string, string>()

jest.mock('@/chat/transport', () => ({ createChatTransport: () => ({ sendMessages: (...args: unknown[]) => mockSendMessages(...args) }) }))
jest.mock('@/chat/endpoints', () => ({ foremanEndpoints: () => ({}) }))
jest.mock('@/api/foreman', () => ({ fetchForemanConversation: () => Promise.resolve({ sessionId: 'general-1' }) }))
jest.mock('@/notifications/background-caller', () => ({ backgroundCaller: jest.fn() }))
jest.mock('expo-file-system', () => {
    class File {
        readonly name: string
        constructor(_: string, name: string) {
            this.name = name
        }
        get exists() {
            return mockFiles.has(this.name)
        }
        textSync() {
            return mockFiles.get(this.name) ?? ''
        }
        write(text: string) {
            mockFiles.set(this.name, text)
        }
        delete() {
            mockFiles.delete(this.name)
        }
    }
    class Directory {
        list() {
            return [...mockFiles.keys()].map(name => new File('documents', name))
        }
    }
    return { Paths: { document: 'documents' }, File, Directory }
})

const CALLER = { accessToken: 'jwt', workspaceId: 7 }
const signedIn = () => Promise.resolve(CALLER)

function streamOf(chunks: UIMessageChunk[]): ReadableStream<UIMessageChunk> {
    return new ReadableStream({
        start(controller) {
            chunks.forEach(chunk => controller.enqueue(chunk))
            controller.close()
        },
    })
}

beforeEach(() => {
    mockFiles.clear()
    mockSendMessages.mockReset()
})

describe('streamedReply', () => {
    it('joins what the Chief of Staff writes, and says when its run failed', async () => {
        const signal = new AbortController().signal
        await expect(streamedReply(streamOf([{ type: 'start' }, { type: 'text-delta', id: 't', delta: 'Two things: ' }, { type: 'text-delta', id: 't', delta: 'approve Nova.' }, { type: 'finish' }]), signal)).resolves.toEqual({ text: 'Two things: approve Nova.', failed: false })
        await expect(streamedReply(streamOf([{ type: 'error', errorText: 'budget' }]), signal)).resolves.toEqual({ text: '', failed: true })
    })
})

describe('shortReply', () => {
    it('keeps what a wrist reads', () => {
        expect(shortReply('  ')).toBeNull()
        expect(shortReply(' Done. ')).toBe('Done.')
        const long = shortReply('a'.repeat(CHIEF_REPLY_MAX_CHARS + 50))!
        expect(long).toHaveLength(CHIEF_REPLY_MAX_CHARS)
        expect(long.endsWith('…')).toBe(true)
    })
})

describe('askChiefFromWatch', () => {
    it('sends the message to General and hands its answer back, kept for the next crews', async () => {
        mockSendMessages.mockResolvedValue(streamOf([{ type: 'text-delta', id: 't', delta: 'On it.' }]))
        await expect(askChiefFromWatch({ kind: 'chief', id: 'r1', text: " What's left today? " }, signedIn)).resolves.toEqual({ kind: 'chief', id: 'r1', status: 'answered', said: "What's left today?", reply: 'On it.', receipt: '' })
        expect(mockSendMessages.mock.calls[0][0]).toMatchObject({ trigger: 'submit-message', messages: [{ role: 'user', parts: [{ type: 'text', text: "What's left today?" }] }] })
        expect(readChiefExchange(7)).toEqual({ said: "What's left today?", reply: 'On it.' })
        expect(readChiefExchange(8)).toEqual({ said: null, reply: null })
    })

    it('sends in the workspace of the crew the watch shows', async () => {
        jest.mocked(backgroundCaller).mockResolvedValue({ accessToken: 'jwt', workspaceId: 12 })
        mockSendMessages.mockResolvedValue(streamOf([{ type: 'text-delta', id: 't', delta: 'On it.' }, { type: 'finish' }]))
        await expect(askChiefFromWatch({ kind: 'chief', id: 'r5', text: 'Plan my week', workspaceId: 12 })).resolves.toMatchObject({ status: 'answered' })
        expect(backgroundCaller).toHaveBeenCalledWith(12)
    })

    it('keeps thinking when the run writes nothing before the stream ends', async () => {
        mockSendMessages.mockResolvedValue(streamOf([{ type: 'start' }]))
        const outcome = await askChiefFromWatch({ kind: 'chief', id: 'r2', text: 'Plan my week' }, signedIn)
        expect(outcome.status).toBe('thinking')
        // The watch session carries no null: an outcome holding one would never reach the watch.
        expect(outcome).not.toHaveProperty('reply')
    })

    it('keeps thinking when the stream drops once the message left, for the run goes on', async () => {
        mockSendMessages.mockResolvedValue(
            new ReadableStream<UIMessageChunk>({
                pull(controller) {
                    controller.error(new Error('stream dropped'))
                },
            })
        )
        await expect(askChiefFromWatch({ kind: 'chief', id: 'r4', text: 'Plan my week' }, signedIn)).resolves.toMatchObject({ status: 'thinking' })
        expect(readChiefExchange(7)).toEqual({ said: 'Plan my week', reply: null })
    })

    it('says it failed and keeps the exchange before it when the send fails', async () => {
        mockFiles.set('watch-chief-7.json', JSON.stringify({ said: 'Hi', reply: 'Hello' }))
        mockSendMessages.mockRejectedValue(new Error('409'))
        await expect(askChiefFromWatch({ kind: 'chief', id: 'r3', text: 'Plan my week' }, signedIn)).resolves.toMatchObject({ status: 'failed', receipt: 'Your message did not go through. Try again.' })
        expect(readChiefExchange(7)).toEqual({ said: 'Hi', reply: 'Hello' })
    })

    it('forgets every workspace’s exchange at the sign-out, and nothing else', () => {
        mockFiles.set('watch-chief-7.json', JSON.stringify({ said: 'Hi', reply: 'Hello' }))
        mockFiles.set('watch-chief-8.json', JSON.stringify({ said: 'Yo', reply: null }))
        mockFiles.set('notes.json', '{}')
        forgetChiefExchanges()
        expect([...mockFiles.keys()]).toEqual(['notes.json'])
    })
})
