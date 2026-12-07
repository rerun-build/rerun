import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const posthog = vi.hoisted(() => ({
    created: vi.fn(),
    captureException: vi.fn(),
    flush: vi.fn(async () => undefined),
}))

vi.mock('posthog-node', () => ({
    PostHog: vi.fn(function (token: string) {
        posthog.created(token)
        return { captureException: posthog.captureException, flush: posthog.flush }
    }),
}))

const TOKEN = 'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN'

async function freshServer() {
    vi.resetModules()
    return import('./server')
}

beforeEach(() => {
    vi.clearAllMocks()
})

afterEach(() => {
    vi.unstubAllEnvs()
})

describe('captureServerException', () => {
    it('does nothing on an install without a PostHog project', async () => {
        vi.stubEnv(TOKEN, '')
        const { captureServerException } = await freshServer()

        await captureServerException(new Error('boom'), { source: 'request' })

        expect(posthog.created).not.toHaveBeenCalled()
        expect(posthog.captureException).not.toHaveBeenCalled()
    })

    it('does nothing in development', async () => {
        vi.stubEnv(TOKEN, 'phc_test')
        vi.stubEnv('NODE_ENV', 'development')
        const { captureServerException } = await freshServer()

        await captureServerException(new Error('boom'))

        expect(posthog.captureException).not.toHaveBeenCalled()
    })

    it('sends the error with its context, without a person, and flushes it', async () => {
        vi.stubEnv(TOKEN, 'phc_test')
        const { captureServerException } = await freshServer()
        const failure = new Error('relation "agents" does not exist')

        await captureServerException(failure, { source: 'request', method: 'POST', path: '/api/chat', workspace_id: 12 })

        expect(posthog.created).toHaveBeenCalledWith('phc_test')
        expect(posthog.captureException).toHaveBeenCalledWith(failure, undefined, { source: 'request', method: 'POST', path: '/api/chat', workspace_id: 12, $process_person_profile: false })
        expect(posthog.flush).toHaveBeenCalledOnce()
    })

    it('never rejects when PostHog cannot be reached', async () => {
        vi.stubEnv(TOKEN, 'phc_test')
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        posthog.flush.mockRejectedValueOnce(new Error('ECONNRESET'))
        const { captureServerException } = await freshServer()

        await expect(captureServerException(new Error('boom'))).resolves.toBeUndefined()
        expect(warn).toHaveBeenCalledWith('[posthog] server exception not sent', expect.any(Error))
        warn.mockRestore()
    })
})
