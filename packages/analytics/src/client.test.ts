// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const posthog = vi.hoisted(() => ({
    init: vi.fn(),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
    set_config: vi.fn(),
    config: {} as Record<string, unknown>,
}))

vi.mock('posthog-js', () => ({ default: posthog }))

// `mode` lives in the module: each test starts from a fresh one.
async function freshClient() {
    vi.resetModules()
    return import('./client')
}

function firstGesture() {
    window.dispatchEvent(new Event('pointerdown'))
}

beforeEach(() => {
    vi.clearAllMocks()
    posthog.config = {}
})

describe('startAnalytics', () => {
    it('records the screen by default', async () => {
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't' })
        expect(posthog.init.mock.calls[0][1]).not.toHaveProperty('disable_session_recording')
    })

    it('keeps events but never records the screen with the replay off', async () => {
        const { startAnalytics } = await freshClient()
        startAnalytics({ token: 't', replay: false })
        expect(posthog.init.mock.calls[0][1]).toMatchObject({ disable_session_recording: true, persistence: 'localStorage+cookie', capture_exceptions: true })
    })

    it('starts the recorder on the first gesture, unless the replay is off', async () => {
        const on = await freshClient()
        on.startAnalytics({ token: 't', lateExtensions: true })
        firstGesture()
        expect(posthog.startSessionRecording).toHaveBeenCalledOnce()

        vi.clearAllMocks()
        const off = await freshClient()
        off.startAnalytics({ token: 't', lateExtensions: true, replay: false })
        firstGesture()
        expect(posthog.startSessionRecording).not.toHaveBeenCalled()
        expect(posthog.stopSessionRecording).toHaveBeenCalledOnce()
        expect(posthog.config).toMatchObject({ capture_heatmaps: undefined, capture_dead_clicks: undefined })
    })
})

describe('startSessionReplay', () => {
    it('runs the anonymous replay after a refusal', async () => {
        const { startSessionReplay } = await freshClient()
        startSessionReplay({ token: 't' })
        expect(posthog.init).toHaveBeenCalledOnce()
    })

    it('runs nothing after a refusal when the replay is off', async () => {
        const { startSessionReplay } = await freshClient()
        startSessionReplay({ token: 't', replay: false })
        expect(posthog.init).not.toHaveBeenCalled()
    })
})

describe('setSessionReplay', () => {
    it('stops a recorder already running once the workspace turns out to have it off', async () => {
        const { startAnalytics, setSessionReplay } = await freshClient()
        startAnalytics({ token: 't', lateExtensions: true })
        firstGesture()
        expect(posthog.startSessionRecording).toHaveBeenCalledOnce()

        setSessionReplay(false)
        expect(posthog.stopSessionRecording).toHaveBeenCalledOnce()
    })

    it('starts a held recorder once the workspace allows it, and only once', async () => {
        const { startAnalytics, setSessionReplay } = await freshClient()
        startAnalytics({ token: 't', lateExtensions: true, replay: false })
        firstGesture()
        expect(posthog.startSessionRecording).not.toHaveBeenCalled()

        setSessionReplay(true)
        setSessionReplay(true)
        expect(posthog.startSessionRecording).toHaveBeenCalledOnce()
    })

    it('waits for the first gesture before touching the recorder', async () => {
        const { startAnalytics, setSessionReplay } = await freshClient()
        startAnalytics({ token: 't', lateExtensions: true })
        setSessionReplay(false)
        expect(posthog.stopSessionRecording).not.toHaveBeenCalled()

        firstGesture()
        expect(posthog.startSessionRecording).not.toHaveBeenCalled()
        expect(posthog.stopSessionRecording).toHaveBeenCalledOnce()
    })

    it('runs the replay of a refusal held back once the workspace allows it', async () => {
        const { startSessionReplay, setSessionReplay } = await freshClient()
        startSessionReplay({ token: 't', replay: false })
        expect(posthog.init).not.toHaveBeenCalled()

        setSessionReplay(true)
        expect(posthog.init).toHaveBeenCalledOnce()
    })

    it('outlives the runtime of a later start, such as accepting the cookies', async () => {
        const { startAnalytics, setSessionReplay } = await freshClient()
        setSessionReplay(false)
        startAnalytics({ token: 't' })
        expect(posthog.init.mock.calls[0][1]).toMatchObject({ disable_session_recording: true })
    })
})
