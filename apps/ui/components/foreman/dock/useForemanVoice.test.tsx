// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { VoiceRecording } from '@/hooks/useVoiceRecorder'
import { fakeRecordingsDb } from '@/test/fake-recordings-db'

const recording: VoiceRecording = { blob: new Blob(['audio']), durationMs: 1200, levels: [0.2, 0.5], format: { extension: 'webm', mimeType: 'audio/webm', transcriptionFormat: 'webm' } }

const client = vi.hoisted(() => ({ uploadVoiceRecording: vi.fn(), transcribeVoiceRecording: vi.fn() }))
vi.mock('@/lib/voice/client', () => client)
const toast = vi.hoisted(() => ({ error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ user: { id: 'u1' }, workspace: { id: 7 } }) }))
vi.mock('@/hooks/useVoiceRecorder', () => ({ useVoiceRecorder: () => ({ stream: null, start: async () => {}, stop: async () => recording, cancel: () => {} }) }))
const space = vi.hoisted(() => ({ release: () => {} }))
vi.mock('@/hooks/usePushToTalk', () => ({
    usePushToTalk: ({ onRelease }: { onRelease: () => void }) => {
        space.release = onRelease
    },
}))
const foreman = vi.hoisted(() => ({ engage: vi.fn(), sendToForeman: vi.fn() }))
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: { getState: () => foreman } }))

fakeRecordingsDb()
vi.stubGlobal('BroadcastChannel', undefined)
const { useForemanVoice } = await import('./useForemanVoice')
const { dropKeptRecordings, keptRecordings, markInThread } = await import('@/lib/voice/kept-recordings')

let root: Root
let current: ReturnType<typeof useForemanVoice>
function Harness() {
    const voice = useForemanVoice(true)
    useEffect(() => {
        current = voice
    })
    return null
}

const network = (online: boolean) =>
    act(async () => {
        vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online)
        window.dispatchEvent(new Event(online ? 'online' : 'offline'))
    })
const speak = async () => {
    await act(async () => space.release())
    await vi.waitFor(async () => {
        await act(async () => {})
        expect(current.status).toBe('idle')
    })
}

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    client.transcribeVoiceRecording.mockReset().mockResolvedValue('what is late?')
    foreman.sendToForeman.mockReset()
    toast.error.mockReset()
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(createElement(Harness)))
})

afterEach(async () => {
    await act(async () => root.unmount())
    await dropKeptRecordings(() => true)
    vi.restoreAllMocks()
})

describe('what is said holding Space on the board', () => {
    it('leaves as its words alone, and stays on this device until they are in the conversation', async () => {
        await speak()
        expect(foreman.sendToForeman).toHaveBeenCalledExactlyOnceWith('what is late?')
        expect(client.uploadVoiceRecording).not.toHaveBeenCalled()
        expect(keptRecordings().kept).toHaveLength(1)
        expect(current.kept?.draft.state).toBe('sending')
        await act(async () => markInThread(keptRecordings().kept[0].id, true))
        expect(current.kept).toBeNull()
    })

    it('waits in the pill when the network is gone, and leaves in one press', async () => {
        await network(false)
        await speak()
        expect(foreman.sendToForeman).not.toHaveBeenCalled()
        expect(current.kept?.draft.state).toBe('offline')
        expect(current.status).toBe('idle')
        await network(true)
        expect(current.kept?.draft.state).toBe('ready')
        await act(async () => current.kept?.onSend())
        await vi.waitFor(() => expect(foreman.sendToForeman).toHaveBeenCalledExactlyOnceWith('what is late?'))
    })

    it('waits without a raw error when the request fails', async () => {
        client.transcribeVoiceRecording.mockRejectedValueOnce(new TypeError('Failed to fetch'))
        await speak()
        expect(current.kept?.draft.state).toBe('ready')
        expect(toast.error).not.toHaveBeenCalled()
    })

    it('is dropped when nothing was heard, or when thrown away', async () => {
        client.transcribeVoiceRecording.mockResolvedValueOnce('')
        await speak()
        expect(toast.error).toHaveBeenCalledOnce()
        await vi.waitFor(() => expect(keptRecordings().kept).toHaveLength(0))
        await network(false)
        await speak()
        await act(async () => current.kept?.onDiscard())
        await vi.waitFor(() => expect(keptRecordings().kept).toHaveLength(0))
    })
})
