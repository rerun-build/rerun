import { act, renderHook, waitFor } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { ApiError } from '@/api/client'
import { transcribeRecording, uploadVoiceRecording } from '@/api/uploads'
import { dropKeptRecordings, keptRecordings } from '@/data/voice-drafts'

import { findSentVoiceThread } from './sent-voice-thread'
import { useVoiceDrafts } from './useVoiceDrafts'

jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${Math.random().toString(36).slice(2)}` }))
jest.mock('expo-file-system', () => ({
    Paths: { document: 'doc' },
    Directory: class {
        create() {}
    },
    File: class {
        uri = 'file:///doc/voice-drafts/a.m4a'
        exists = false
        writeSync() {}
        moveSync() {}
    },
}))
jest.mock('@/api/uploads', () => ({ uploadVoiceRecording: jest.fn(), transcribeRecording: jest.fn() }))
jest.mock('./sent-voice-thread', () => ({ findSentVoiceThread: jest.fn() }))
jest.mock('@/auth/AuthProvider', () => {
    const auth = { me: { user: { id: 'u1' }, workspace: { id: 7 } } }
    return { useAuth: () => auth }
})

type Options = Parameters<typeof useVoiceDrafts>[0]

const take = { uri: 'file:///cache/take.m4a', durationMs: 1200, levels: [0.2, 0.5] }
const alone = { quote: null, attachments: async () => [] }
const deliver = jest.fn()
const openThread = jest.fn()
const reread = jest.fn(async () => {})
const base: Options = { conversation: 'agent-1-s1', caller: {} as Options['caller'], owner: { kind: 'agent', agentId: 'agent-1' }, messages: [], queued: [], status: 'ready', shown: true, read: true, reread, deliver }
const said = (text: string) => ({ role: 'user', parts: [{ type: 'text', text }] })
const answer = { role: 'assistant', parts: [{ type: 'text', text: 'On it' }] }

const open = (change: Partial<Options> = {}) => renderHook((props: Options) => useVoiceDrafts(props), { initialProps: { ...base, ...change } })
type Hook = Awaited<ReturnType<typeof open>>
const states = (hook: Hook) => hook.result.current.drafts.map(({ state }) => state)
const keep = (hook: Hook, company: Parameters<Hook['result']['current']['keep']>[1] = alone) => act(async () => hook.result.current.keep(take, company))
const sentText = () => deliver.mock.calls[0][0] as string

beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(uploadVoiceRecording).mockResolvedValue('chat-uploads/a.m4a')
    jest.mocked(transcribeRecording).mockResolvedValue(' send both quotes ')
    jest.mocked(findSentVoiceThread).mockResolvedValue(null)
    jest.spyOn(Alert, 'alert').mockImplementation(() => {})
})
afterEach(() => act(async () => dropKeptRecordings(() => true)))

describe('a voice message on the phone', () => {
    it('leaves on its own, and is only let go once the reply has begun', async () => {
        const hook = await open()
        await keep(hook)
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        expect(sentText()).toContain('chat-uploads/a.m4a')
        expect(states(hook)).toEqual(['sending'])
        await hook.rerender({ ...base, status: 'submitted', messages: [said(sentText())] })
        expect(states(hook)).toEqual([])
        expect(keptRecordings().kept).toHaveLength(1)
        await hook.rerender({ ...base, status: 'streaming', messages: [said(sentText()), answer] })
        expect(keptRecordings().kept).toHaveLength(0)
    })

    it('stays when the network fails, survives the screen, and only asks again for what is missing', async () => {
        jest.mocked(transcribeRecording).mockRejectedValueOnce(new TypeError('Network request failed'))
        const hook = await open()
        await keep(hook)
        await waitFor(() => expect(states(hook)).toEqual(['ready']))
        expect(Alert.alert).not.toHaveBeenCalled()
        await hook.unmount()
        const back = await open()
        expect(states(back)).toEqual(['ready'])
        await act(async () => back.result.current.send(back.result.current.drafts[0].id))
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        expect(uploadVoiceRecording).toHaveBeenCalledTimes(1)
        expect(transcribeRecording).toHaveBeenCalledTimes(2)
    })

    it('says why the hub refused it', async () => {
        jest.mocked(transcribeRecording).mockRejectedValueOnce(new ApiError(413, 'Too large'))
        const hook = await open()
        await keep(hook)
        await waitFor(() => expect(Alert.alert).toHaveBeenCalledWith(expect.any(String), 'Too large'))
        expect(states(hook)).toEqual(['ready'])
    })

    it('waits, unsent, when a file joined to it did not arrive', async () => {
        const hook = await open()
        await keep(hook, { quote: null, attachments: () => Promise.reject(new Error('Network request failed')) })
        await waitFor(() => expect(states(hook)).toEqual(['ready']))
        expect(deliver).not.toHaveBeenCalled()
    })

    it('comes back when the conversation opened again does not hold it, and goes when it does', async () => {
        const hook = await open()
        await keep(hook)
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        await hook.rerender({ ...base, status: 'error', messages: [said(sentText())] })
        expect(states(hook)).toEqual([])
        await hook.unmount()
        const without = await open({ messages: [answer] })
        expect(states(without)).toEqual(['ready'])
        await without.unmount()
        await open({ messages: [said(sentText()), answer] })
        expect(keptRecordings().kept).toHaveLength(0)
    })

    it('cannot be sent again before the hub said whether it had arrived', async () => {
        const hook = await open()
        await keep(hook)
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        await hook.unmount()
        deliver.mockClear()
        const back = await open({ read: false, messages: [answer] })
        expect(back.result.current.drafts).toMatchObject([{ state: 'ready', unsure: true }])
        const { id } = back.result.current.drafts[0]
        await act(async () => back.result.current.send(id))
        expect(deliver).not.toHaveBeenCalled()
        await back.rerender({ ...base, messages: [answer] })
        expect(back.result.current.drafts).toMatchObject([{ state: 'ready', unsure: false }])
        await act(async () => back.result.current.send(id))
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
    })

    it('has the conversation read again until the hub answers, for one that may have arrived', async () => {
        const hook = await open()
        await keep(hook)
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        await hook.unmount()
        jest.useFakeTimers()
        try {
            const back = await open({ read: false, messages: [answer] })
            await act(async () => jest.advanceTimersByTime(11_000))
            expect(reread).toHaveBeenCalledTimes(2)
            await back.rerender({ ...base, read: false, messages: [answer], status: 'streaming' })
            await act(async () => jest.advanceTimersByTime(20_000))
            expect(reread).toHaveBeenCalledTimes(2)
            await back.rerender({ ...base, messages: [answer] })
            await act(async () => jest.advanceTimersByTime(20_000))
            expect(reread).toHaveBeenCalledTimes(2)
            expect(back.result.current.drafts).toMatchObject([{ state: 'ready', unsure: false }])
        } finally {
            jest.useRealTimers()
        }
    })

    it('can be sent before the conversation is read when it never left', async () => {
        jest.mocked(transcribeRecording).mockRejectedValueOnce(new TypeError('Network request failed'))
        const hook = await open({ read: false })
        await keep(hook)
        await waitFor(() => expect(hook.result.current.drafts).toMatchObject([{ state: 'ready', unsure: false }]))
        await act(async () => hook.result.current.send(hook.result.current.drafts[0].id))
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
    })

    it('follows a new conversation to its session, and shows in no other', async () => {
        jest.mocked(transcribeRecording).mockRejectedValue(new TypeError('Network request failed'))
        const hook = await open({ conversation: 'agent-1-new' })
        await keep(hook)
        await waitFor(() => expect(states(hook)).toEqual(['ready']))
        await hook.rerender({ ...base, conversation: 'agent-1-s9' })
        expect(states(hook)).toEqual(['ready'])
        const other = await open({ conversation: 'agent-1-new' })
        expect(states(other)).toEqual([])
    })

    it('is found again by a General opened on its session without having seen it born', async () => {
        const hook = await open({ conversation: 'agent-1-general', bornIn: 'agent-1-general' })
        await keep(hook)
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        await hook.unmount()
        const thread = await open({ conversation: 'agent-1-s2', messages: [said('hello'), answer] })
        expect(states(thread)).toEqual([])
        await thread.unmount()
        const general = await open({ conversation: 'agent-1-s1', bornIn: 'agent-1-general', messages: [said('hello'), answer] })
        expect(states(general)).toEqual(['ready'])
        const readBack = { role: 'user', parts: [], metadata: { voice: { transcript: 'send both quotes', src: 'chat-uploads/a.m4a', durationMs: 1200 } } }
        await general.rerender({ ...base, bornIn: 'agent-1-general', messages: [readBack, answer] })
        expect(states(general)).toEqual([])
        expect(keptRecordings().kept).toHaveLength(0)
    })

    it('is let go by the thread that holds it, when the app closed before that thread had a name', async () => {
        const hook = await open({ conversation: 'agent-1-new' })
        await keep(hook)
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        await hook.unmount()
        const thread = await open({ conversation: 'agent-1-s4', messages: [said(sentText()), answer] })
        expect(states(thread)).toEqual([])
        expect(keptRecordings().kept).toHaveLength(0)
    })

    it('throws away what is discarded', async () => {
        jest.mocked(uploadVoiceRecording).mockRejectedValue(new TypeError('Network request failed'))
        const hook = await open()
        await keep(hook)
        await waitFor(() => expect(states(hook)).toEqual(['ready']))
        await act(async () => hook.result.current.discard(hook.result.current.drafts[0].id))
        expect(states(hook)).toEqual([])
    })
})

// The app closed on the very first message of a new conversation: it may have arrived all the same.
describe('a voice message whose new conversation was cut off before it had a name', () => {
    const fresh: Partial<Options> = { conversation: 'agent-1-new', newThreadOf: 'agent-1', openThread }

    async function cutOffThenSentAgain() {
        const hook = await open(fresh)
        await keep(hook)
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        expect(findSentVoiceThread).not.toHaveBeenCalled()
        await hook.unmount()
        deliver.mockClear()
        const back = await open(fresh)
        expect(states(back)).toEqual(['ready'])
        await act(async () => back.result.current.send(back.result.current.drafts[0].id))
        await waitFor(() => expect(findSentVoiceThread).toHaveBeenCalledTimes(1))
        return back
    }

    it('opens the thread that holds it instead of saying it twice', async () => {
        jest.mocked(findSentVoiceThread).mockResolvedValue('s5')
        await cutOffThenSentAgain()
        await waitFor(() => expect(openThread).toHaveBeenCalledWith('s5'))
        expect(deliver).not.toHaveBeenCalled()
    })

    it('leaves when no thread holds it', async () => {
        await cutOffThenSentAgain()
        await waitFor(() => expect(deliver).toHaveBeenCalledTimes(1))
        expect(openThread).not.toHaveBeenCalled()
    })

    it('stays when nobody can tell whether it arrived', async () => {
        jest.mocked(findSentVoiceThread).mockRejectedValue(new TypeError('Network request failed'))
        const back = await cutOffThenSentAgain()
        await waitFor(() => expect(states(back)).toEqual(['ready']))
        expect(deliver).not.toHaveBeenCalled()
        expect(openThread).not.toHaveBeenCalled()
    })
})
