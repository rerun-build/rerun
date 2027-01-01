// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VoiceRecording } from './useVoiceRecorder'

const recording: VoiceRecording = { blob: new Blob(['audio']), durationMs: 1200, levels: [0.2, 0.5], format: { extension: 'webm', mimeType: 'audio/webm', transcriptionFormat: 'webm' } }

const client = vi.hoisted(() => ({ transcribeVoiceRecording: vi.fn() }))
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
const onMessage = vi.fn()
const onDictation = vi.fn()

function Harness() {
    const voice = useVoiceMessage({ onMessage, onDictation })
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
    onMessage.mockReset()
    onDictation.mockReset()
    recorder.stop.mockReset().mockResolvedValue(recording)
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
    it('hands a message over as it was recorded, and frees the field', async () => {
        await record()
        expect(onMessage).toHaveBeenCalledExactlyOnceWith(recording)
        expect(client.transcribeVoiceRecording).not.toHaveBeenCalled()
        expect(voice().status).toBe('idle')
    })

    it('keeps only the words of a dictation, which never enters the conversation', async () => {
        await record('dictation')
        expect(onMessage).not.toHaveBeenCalled()
        expect(onDictation).toHaveBeenCalledWith('what changed in the report?')
    })

    it('retries a failed dictation as a dictation', async () => {
        onDictation.mockRejectedValueOnce(new Error('offline'))
        await record('dictation')
        await act(async () => {
            voice().retry()
        })
        await vi.waitFor(() => expect(onDictation).toHaveBeenCalledTimes(2))
        expect(onDictation).toHaveBeenLastCalledWith('what changed in the report?')
        expect(onMessage).not.toHaveBeenCalled()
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
        expect(onMessage).not.toHaveBeenCalled()
    })

    it('sends the recording it kept once the person clicks send', async () => {
        await toTheCap()
        await act(async () => {
            await voice().finish()
        })
        expect(recorder.stop).toHaveBeenCalledOnce()
        expect(onMessage).toHaveBeenCalledExactlyOnceWith(recording)
        expect(voice().status).toBe('idle')
    })

    it('leaves nothing behind once discarded', async () => {
        await toTheCap()
        await act(async () => {
            voice().discard()
        })
        expect(voice().status).toBe('idle')
        expect(onMessage).not.toHaveBeenCalled()
    })

    it('waits the same way for a question dictated on the side', async () => {
        await toTheCap('dictation')
        expect(onDictation).not.toHaveBeenCalled()
        await act(async () => {
            await voice().finish()
        })
        expect(onDictation).toHaveBeenCalledWith('what changed in the report?')
    })
})
