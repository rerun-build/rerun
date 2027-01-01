// @vitest-environment happy-dom
import type { ChatStatus, UIMessage } from 'ai'
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RefusalError } from '@/hooks/useErrorText'
import { fakeRecordingsDb } from '@/test/fake-recordings-db'
import type { VoiceRecording } from './useVoiceRecorder'

const recording: VoiceRecording = { blob: new Blob(['audio']), durationMs: 1200, levels: [0.2, 0.5], format: { extension: 'webm', mimeType: 'audio/webm', transcriptionFormat: 'webm' } }
const alone = { quote: null, attachments: async () => [] }

const client = vi.hoisted(() => ({ uploadVoiceRecording: vi.fn(), transcribeVoiceRecording: vi.fn() }))
vi.mock('@/lib/voice/client', () => client)
const threads = vi.hoisted(() => ({ findSentVoiceThread: vi.fn() }))
vi.mock('@/lib/voice/sent-voice-thread', () => threads)
const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ user: { id: 'u1' }, workspace: { id: 7 } }) }))

fakeRecordingsDb()
vi.stubGlobal('BroadcastChannel', undefined)
const { useVoiceDrafts } = await import('./useVoiceDrafts')
const { dropKeptRecordings, keepRecording, keptRecordings, markSending, recordingToKeep } = await import('@/lib/voice/kept-recordings')

type Options = Parameters<typeof useVoiceDrafts>[0]

let root: Root
let props: Options
let current: ReturnType<typeof useVoiceDrafts>
const deliver = vi.fn()
const adoptThread = vi.fn()
const target = { kind: 'agent', agentId: 'scout' } as const

function Harness(options: Options) {
    const drafts = useVoiceDrafts(options)
    useEffect(() => {
        current = drafts
    })
    return null
}

async function show(change: Partial<Options> = {}) {
    props = { ...props, ...change }
    await act(async () => root.render(createElement(Harness, props)))
}

async function open(change: Partial<Options> = {}) {
    root = createRoot(document.createElement('div'))
    props = { conversation: 's1', target, messages: [], status: 'ready', read: true, queued: [], deliver }
    await show(change)
}

// What keep() hands back is waited for: the attempt it starts is over.
const keep = (company: Parameters<typeof current.keep>[1] = alone) => act(async () => current.keep(recording, company))
const keepWithoutWaiting = () =>
    act(async () => {
        current.keep(recording, alone)
    })

const network = (online: boolean) =>
    act(async () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
        window.dispatchEvent(new Event(online ? 'online' : 'offline'))
    })
const states = () => current.drafts.map(({ state }) => state)
const said = (text: string): UIMessage => ({ id: 'm1', role: 'user', parts: [{ type: 'text', text }] })
const answer: UIMessage = { id: 'm2', role: 'assistant', parts: [{ type: 'text', text: 'On it' }] }
const chatIs = (status: ChatStatus, messages: UIMessage[]) => show({ status, messages })

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    deliver.mockReset()
    adoptThread.mockReset()
    threads.findSentVoiceThread.mockReset().mockResolvedValue(null)
    toast.error.mockReset()
    client.uploadVoiceRecording.mockReset().mockResolvedValue('chat-uploads/a-voice.webm')
    client.transcribeVoiceRecording.mockReset().mockResolvedValue('send both quotes')
    await open()
})

afterEach(async () => {
    await act(async () => root.unmount())
    await dropKeptRecordings(() => true)
    vi.restoreAllMocks()
})

describe('a voice message on its way out', () => {
    it('leaves on its own, and is only let go once the reply has begun', async () => {
        await keep()
        const text = deliver.mock.calls[0][0] as string
        expect(text).toContain('send both quotes')
        expect(text).toContain('chat-uploads/a-voice.webm')
        expect(states()).toEqual(['sending'])
        await chatIs('submitted', [said(text)])
        expect(states()).toEqual([])
        expect(keptRecordings().kept).toHaveLength(1)
        await chatIs('streaming', [said(text), answer])
        expect(keptRecordings().kept).toHaveLength(0)
    })

    it('leaves with the quote and the files that came with it', async () => {
        await keep({ quote: { from: 'Closer', messageId: 'm0', text: 'the yearly plan' }, attachments: async () => ['chat-uploads/q.pdf'] })
        expect(deliver.mock.calls[0][0]).toMatch(/^<quote from="Closer"[\s\S]*chat-uploads\/q\.pdf\]$/)
    })

    it('waits, unsent, when a file joined to it did not arrive', async () => {
        await keep({
            quote: null,
            attachments: async () => {
                throw new Error('One file failed')
            },
        })
        expect(deliver).not.toHaveBeenCalled()
        expect(states()).toEqual(['ready'])
        expect(toast.error).toHaveBeenCalledWith('One file failed')
    })

    it('is let go once it waits in the queue', async () => {
        await keep()
        await show({ queued: [{ text: deliver.mock.calls[0][0] }] })
        expect(keptRecordings().kept).toHaveLength(0)
    })
})

describe('a voice message the network held back', () => {
    it('stays through a reload and leaves in one press', async () => {
        await network(false)
        await keep()
        expect(client.uploadVoiceRecording).not.toHaveBeenCalled()
        expect(states()).toEqual(['offline'])
        await act(async () => root.unmount())
        await open()
        expect(states()).toEqual(['offline'])
        await network(true)
        expect(states()).toEqual(['ready'])
        expect(deliver).not.toHaveBeenCalled()
        await act(async () => current.send(current.drafts[0].id))
        await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce())
    })

    it.each([
        ['the words', client.transcribeVoiceRecording, client.uploadVoiceRecording],
        ['the audio', client.uploadVoiceRecording, client.transcribeVoiceRecording],
    ])('only asks again for %s when the rest had arrived', async (_what, broken, done) => {
        broken.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        await keep()
        await vi.waitFor(() => expect(states()).toEqual(['ready']))
        expect(toast.error).not.toHaveBeenCalled()
        await act(async () => current.send(current.drafts[0].id))
        await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce())
        expect(broken).toHaveBeenCalledTimes(2)
        expect(done).toHaveBeenCalledOnce()
    })

    it('gives up on a request when the network goes, instead of sending for ever', async () => {
        client.transcribeVoiceRecording.mockImplementation((_blob: Blob, _format: string, { signal }: { signal: AbortSignal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('gone', 'AbortError')))))
        await keepWithoutWaiting()
        await vi.waitFor(() => expect(client.transcribeVoiceRecording).toHaveBeenCalled())
        expect(states()).toEqual(['sending'])
        await network(false)
        await vi.waitFor(() => expect(states()).toEqual(['offline']))
    })

    it('comes back when the conversation read again does not hold it', async () => {
        await keep()
        const text = deliver.mock.calls[0][0] as string
        await chatIs('error', [said(text)])
        expect(states()).toEqual([])
        await chatIs('ready', [said(text), said('something else'), answer])
        expect(keptRecordings().kept).toHaveLength(1)
        await act(async () => root.unmount())
        await open({ messages: [answer] })
        expect(states()).toEqual(['ready'])
    })

    it('is let go when it had arrived after all', async () => {
        await keep()
        const text = deliver.mock.calls[0][0] as string
        await chatIs('error', [said(text)])
        await act(async () => root.unmount())
        await open({ messages: [said(text), answer] })
        await vi.waitFor(() => expect(keptRecordings().kept).toHaveLength(0))
    })

    it('is let go by the thread that holds it, when the page closed before that thread had a name', async () => {
        await show({ conversation: 'tab-1', bornIn: 'tab-1' })
        await keep()
        const text = deliver.mock.calls[0][0] as string
        await act(async () => root.unmount())
        await open({ conversation: 's4', bornIn: 'tab-2', messages: [said(text), answer] })
        expect(states()).toEqual([])
        await vi.waitFor(() => expect(keptRecordings().kept).toHaveLength(0))
    })

    it('waits again when the engine hands it back', async () => {
        await keep()
        const text = deliver.mock.calls[0][0] as string
        await act(async () => expect(current.takeBack(text)).toBe(true))
        expect(states()).toEqual(['ready'])
        expect(current.takeBack('typed by hand')).toBe(false)
    })
})

// The page closed on the very first message of a new conversation: it may have arrived all the same.
describe('a voice message whose new conversation was cut off before it had a name', () => {
    const fresh = (uid: string): Partial<Options> => ({ conversation: uid, bornIn: uid, newThreadOf: 'scout', adoptThread })

    async function cutOffThenSentAgain() {
        await show(fresh('tab-1'))
        await keep()
        expect(deliver).toHaveBeenCalledOnce()
        expect(threads.findSentVoiceThread).not.toHaveBeenCalled()
        await act(async () => root.unmount())
        deliver.mockClear()
        await open(fresh('tab-1'))
        expect(states()).toEqual(['ready'])
        await act(async () => current.send(current.drafts[0].id))
        await vi.waitFor(() => expect(keptRecordings().sending.size).toBe(0))
    }

    it('becomes the thread that holds it instead of saying it twice', async () => {
        threads.findSentVoiceThread.mockResolvedValue({ id: 's5', title: 'Quotes' })
        await cutOffThenSentAgain()
        expect(threads.findSentVoiceThread).toHaveBeenCalledWith('scout', expect.objectContaining({ path: 'chat-uploads/a-voice.webm' }))
        expect(adoptThread).toHaveBeenCalledExactlyOnceWith('s5', 'Quotes')
        expect(deliver).not.toHaveBeenCalled()
    })

    it('stays when nobody can tell whether it arrived', async () => {
        threads.findSentVoiceThread.mockRejectedValue(new Error('threads not read'))
        await cutOffThenSentAgain()
        expect(deliver).not.toHaveBeenCalled()
        expect(adoptThread).not.toHaveBeenCalled()
        expect(states()).toEqual(['ready'])
    })

    it('leaves when no thread holds it', async () => {
        await show(fresh('tab-1'))
        await keep()
        await act(async () => root.unmount())
        deliver.mockClear()
        await open(fresh('tab-1'))
        await act(async () => current.send(current.drafts[0].id))
        await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce())
        expect(adoptThread).not.toHaveBeenCalled()
    })

    it('is not looked for in a conversation that has a session', async () => {
        await keep()
        await act(async () => root.unmount())
        await open()
        await act(async () => current.send(current.drafts[0].id))
        await vi.waitFor(() => expect(deliver).toHaveBeenCalledTimes(2))
        expect(threads.findSentVoiceThread).not.toHaveBeenCalled()
    })
})

describe('what stays with the person', () => {
    it('keeps a recording nothing was heard in', async () => {
        client.transcribeVoiceRecording.mockResolvedValue('')
        await keep()
        await vi.waitFor(() => expect(states()).toEqual(['ready']))
        expect(toast.error).toHaveBeenCalledOnce()
    })

    it('says why the hub refused it', async () => {
        client.transcribeVoiceRecording.mockRejectedValue(new RefusalError({ error: 'Too large' }))
        await keep()
        await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Too large'))
    })

    it('sends once, however many presses', async () => {
        await network(false)
        await keep()
        await network(true)
        const { id } = current.drafts[0]
        await act(async () => {
            current.send(id)
            current.send(id)
        })
        await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce())
        expect(client.uploadVoiceRecording).toHaveBeenCalledOnce()
    })

    it('throws away what is discarded', async () => {
        await network(false)
        await keep()
        await act(async () => current.discard(current.drafts[0].id))
        expect(states()).toEqual([])
        expect(keptRecordings().kept).toHaveLength(0)
    })

    it('follows a conversation from its tab to its session, and shows in no other', async () => {
        await network(false)
        await show({ conversation: 'tab-1' })
        await keep()
        await show({ conversation: 's9', bornIn: 'tab-1' })
        expect(states()).toEqual(['offline'])
        await vi.waitFor(() => expect(keptRecordings().kept[0].conversation).toBe('s9'))
        await show({ conversation: 's2', bornIn: undefined })
        expect(states()).toEqual([])
    })

    it('never leaves in the conversation opened meanwhile, and goes once its own is back', async () => {
        let hear = (_words: string) => {}
        client.transcribeVoiceRecording.mockImplementationOnce(() => new Promise<string>(resolve => (hear = resolve)))
        await keepWithoutWaiting()
        await vi.waitFor(() => expect(client.transcribeVoiceRecording).toHaveBeenCalled())
        await show({ conversation: 's2' })
        await act(async () => {
            hear('send both quotes')
            await new Promise(resolve => setTimeout(resolve, 30))
        })
        expect(deliver).not.toHaveBeenCalled()
        await show({ conversation: 's1' })
        await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce())
        expect(client.transcribeVoiceRecording).toHaveBeenCalledOnce()
    })

    it('still leaves when its chat is closed before it is ready', async () => {
        let hear = (_words: string) => {}
        client.transcribeVoiceRecording.mockImplementationOnce(() => new Promise<string>(resolve => (hear = resolve)))
        await keepWithoutWaiting()
        await vi.waitFor(() => expect(client.transcribeVoiceRecording).toHaveBeenCalled())
        await act(async () => root.unmount())
        hear('send both quotes')
        await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce())
        await vi.waitFor(() => expect(keptRecordings().sending.size).toBe(0))
        await open({ messages: [said(deliver.mock.calls[0][0]), answer] })
        await vi.waitFor(() => expect(keptRecordings().kept).toHaveLength(0))
    })

    it('shows before the conversation has been read, which cannot hold it yet', async () => {
        await network(false)
        await keep()
        await show({ read: false })
        expect(states()).toEqual(['offline'])
    })

    it('waits for the conversation to be read once it was handed over', async () => {
        await keep()
        await act(async () => root.unmount())
        await open({ read: false })
        expect(states()).toEqual([])
        await show({ read: true })
        expect(states()).toEqual(['ready'])
    })
})

// Said holding Space on the board: its words alone leave, through the prompt the column sends.
describe('words spoken from the board', () => {
    const question: UIMessage = { id: 'm3', role: 'assistant', parts: [{ type: 'text', text: 'And the second one?' }] }
    const saidAgain = (text: string): UIMessage => ({ ...said(text), id: 'm4' })

    async function spoken() {
        const kept = { ...recordingToKeep(recording, { userId: 'u1', workspaceId: 7, conversation: 's1', keepsAudio: false, quote: null }), transcript: 'Yes.', mayHaveLeft: true }
        await act(async () => {
            markSending(kept.id, true)
            await keepRecording(kept)
        })
    }

    it('stay when they repeat the last answer, until the conversation holds them too', async () => {
        await show({ messages: [said('Yes.'), question] })
        await spoken()
        expect(keptRecordings().kept).toHaveLength(1)
        await act(async () => expect(current.handOver('Yes.')).toBe(true))
        expect(keptRecordings().kept).toHaveLength(1)
        await chatIs('streaming', [said('Yes.'), question, saidAgain('Yes.'), answer])
        await vi.waitFor(() => expect(keptRecordings().kept).toHaveLength(0))
    })

    it('are not said twice when an earlier try had arrived', async () => {
        await show({ messages: [question], read: false })
        await spoken()
        await act(async () => expect(current.handOver('Yes.')).toBe(true))
        await show({ messages: [question, saidAgain('Yes.'), answer] })
        await act(async () => expect(current.handOver('Yes.')).toBe(false))
    })

    it('let what was typed leave', async () => {
        await spoken()
        await act(async () => expect(current.handOver('Something typed')).toBe(true))
        expect(keptRecordings().kept[0].saidBefore).toBeUndefined()
    })
})
