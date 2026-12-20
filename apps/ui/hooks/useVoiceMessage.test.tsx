// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VoiceRecording } from './useVoiceRecorder'

const recording: VoiceRecording = { blob: new Blob(['audio']), durationMs: 1200, levels: [0.2, 0.5], format: { extension: 'webm', mimeType: 'audio/webm', transcriptionFormat: 'webm' } }

const client = vi.hoisted(() => ({ uploadVoiceRecording: vi.fn(), transcribeVoiceRecording: vi.fn() }))
vi.mock('@/lib/voice/client', () => client)
vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))
// The recorder's own length cap, reached by calling what the hook handed it.
const recorder = vi.hoisted(() => ({ reachLimit: () => {}, stop: vi.fn() }))
vi.mock('./useVoiceRecorder', () => ({
    useVoiceRecorder: ({ onLimitReached }: { onLimitReached: () => void }) => {
        recorder.reachLimit = onLimitReached
        return { status: 'idle', stream: null, getLiveState: () => ({ durationMs: 0 }), start: async () => {}, stop: recorder.stop, cancel: () => {} }
    },
}))

const { useVoiceMessage } = await import('./useVoiceMessage')

type Voice = ReturnType<typeof useVoiceMessage>

let container: HTMLDivElement
let root: Root
const handle: { voice?: Voice } = {}
const onSend = vi.fn()

function Harness() {
    const voice = useVoiceMessage({ target: { kind: 'agent', agentId: 'scout' }, dir: 'chat', onSend })
    useEffect(() => {
        handle.voice = voice
    })
    return null
}

const voice = () => handle.voice as Voice

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    root = createRoot(container)
    onSend.mockReset()
    recorder.stop.mockReset().mockResolvedValue(recording)
    client.uploadVoiceRecording.mockReset().mockResolvedValue('chat/voice.webm')
    client.transcribeVoiceRecording.mockReset().mockResolvedValue('what changed in the report?')
    act(() => root.render(createElement(Harness)))
})

afterEach(() => act(() => root.unmount()))

async function record(take?: 'message' | 'dictation') {
    await act(async () => {
        await voice().start(take)
    })
    await act(async () => {
        await voice().finish()
    })
}

describe('useVoiceMessage', () => {
    it('keeps a message: its audio goes next to the conversation and the transcript points back at it', async () => {
        await record()
        expect(client.uploadVoiceRecording).toHaveBeenCalledOnce()
        const [text, take] = onSend.mock.calls[0]
        expect(take).toBe('message')
        expect(text).toContain('what changed in the report?')
        expect(text).toContain('chat/voice.webm')
    })

    it('keeps only the words of a dictation, which never enters the conversation', async () => {
        await record('dictation')
        expect(client.uploadVoiceRecording).not.toHaveBeenCalled()
        expect(onSend).toHaveBeenCalledWith('what changed in the report?', 'dictation')
    })

    it('retries a failed dictation as a dictation', async () => {
        onSend.mockRejectedValueOnce(new Error('offline'))
        await record('dictation')
        await act(async () => {
            voice().retry()
        })
        await vi.waitFor(() => expect(onSend).toHaveBeenCalledTimes(2))
        expect(onSend).toHaveBeenLastCalledWith('what changed in the report?', 'dictation')
        expect(client.uploadVoiceRecording).not.toHaveBeenCalled()
    })
})

describe('a recording that reaches the length cap (RER-1485)', () => {
    async function toTheCap(take?: 'message' | 'dictation') {
        await act(async () => {
            await voice().start(take)
        })
        await act(async () => {
            recorder.reachLimit()
        })
    }

    it('stops recording and sends nothing on its own', async () => {
        await toTheCap()
        expect(recorder.stop).toHaveBeenCalledOnce()
        expect(voice().status).toBe('held')
        expect(voice().getLiveState().durationMs).toBe(recording.durationMs)
        expect(client.transcribeVoiceRecording).not.toHaveBeenCalled()
        expect(onSend).not.toHaveBeenCalled()
    })

    it('sends the recording it kept once the person clicks send', async () => {
        await toTheCap()
        await act(async () => {
            await voice().finish()
        })
        expect(recorder.stop).toHaveBeenCalledOnce()
        expect(onSend).toHaveBeenCalledOnce()
        expect(onSend.mock.calls[0][0]).toContain(`ms="${recording.durationMs}"`)
        expect(voice().status).toBe('idle')
    })

    it('leaves nothing behind once discarded', async () => {
        await toTheCap()
        await act(async () => {
            voice().discard()
        })
        expect(voice().status).toBe('idle')
        expect(client.uploadVoiceRecording).not.toHaveBeenCalled()
        expect(onSend).not.toHaveBeenCalled()
    })

    it('waits the same way for a question dictated on the side', async () => {
        await toTheCap('dictation')
        expect(onSend).not.toHaveBeenCalled()
        await act(async () => {
            await voice().finish()
        })
        expect(onSend).toHaveBeenCalledWith('what changed in the report?', 'dictation')
    })
})
