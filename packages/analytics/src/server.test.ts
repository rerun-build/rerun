import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const posthog = vi.hoisted(() => ({
    created: vi.fn(),
    captureException: vi.fn(),
    capture: vi.fn(),
    groupIdentify: vi.fn(),
    flush: vi.fn(async () => undefined),
}))

vi.mock('posthog-node', () => ({
    PostHog: vi.fn(function (token: string) {
        posthog.created(token)
        return { capture: posthog.capture, groupIdentify: posthog.groupIdentify, captureException: posthog.captureException, flush: posthog.flush }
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

    it('sends the error with its context, without a person', async () => {
        vi.stubEnv(TOKEN, 'phc_test')
        const { captureServerException } = await freshServer()
        const failure = new Error('relation "agents" does not exist')

        await captureServerException(failure, { source: 'request', method: 'POST', route: '/api/chat', workspace_id: 12 })

        expect(posthog.created).toHaveBeenCalledWith('phc_test')
        expect(posthog.captureException).toHaveBeenCalledWith(failure, undefined, { source: 'request', method: 'POST', route: '/api/chat', workspace_id: 12, $process_person_profile: false })
    })

    it('never rejects when PostHog cannot be reached', async () => {
        vi.stubEnv(TOKEN, 'phc_test')
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        posthog.captureException.mockImplementationOnce(() => {
            throw new Error('client shut down')
        })
        const { captureServerException } = await freshServer()

        await expect(captureServerException(new Error('boom'))).resolves.toBeUndefined()
        expect(warn).toHaveBeenCalledWith('[posthog] server exception not sent', expect.any(Error))
        warn.mockRestore()
    })
})

describe('captureServer', () => {
    beforeEach(() => {
        vi.stubEnv(TOKEN, 'phc_test')
    })

    it('puts the event in the workspace group its properties name', async () => {
        const { captureServer } = await freshServer()

        await captureServer('owner@example.com', 'coworker_created', { workspace_id: 42, origin: 'template' })

        expect(posthog.capture).toHaveBeenCalledWith(expect.objectContaining({ event: 'coworker_created', groups: { workspace: '42' } }))
    })

    it('takes the workspace from the option when the properties do not carry it', async () => {
        const { captureServer } = await freshServer()

        await captureServer('owner@example.com', 'app_slot_added', { app: 'linkedin', trial_slot: false }, { workspaceId: 7 })

        expect(posthog.capture).toHaveBeenCalledWith(expect.objectContaining({ groups: { workspace: '7' } }))
    })

    it('sends no group for an event without a workspace', async () => {
        const { captureServer } = await freshServer()

        await captureServer('owner@example.com', 'email_verification_completed', { via: 'link', delay_seconds: 3 })

        expect(posthog.capture.mock.calls[0][0]).not.toHaveProperty('groups')
    })

    it('sets what it is given on the person and on the workspace, before the flush', async () => {
        const { captureServer } = await freshServer()

        await captureServer('owner@example.com', 'code_redeemed', { workspace_id: 42, plan: 'lifetime', bought_on_rerun: false }, { set: { plan: 'lifetime' }, setWorkspace: { plan: 'lifetime' } })

        expect(posthog.capture).toHaveBeenCalledWith(expect.objectContaining({ properties: { workspace_id: 42, plan: 'lifetime', bought_on_rerun: false, $set: { plan: 'lifetime' } } }))
        expect(posthog.groupIdentify).toHaveBeenCalledExactlyOnceWith({ groupType: 'workspace', groupKey: '42', properties: { plan: 'lifetime' } })
        expect(posthog.groupIdentify.mock.invocationCallOrder[0]).toBeLessThan(posthog.flush.mock.invocationCallOrder[0])
    })

    it('sets nothing on the person nor the workspace by default', async () => {
        const { captureServer } = await freshServer()

        await captureServer('owner@example.com', 'coworker_created', { workspace_id: 42, origin: 'template' })

        expect(posthog.capture.mock.calls[0][0].properties).toEqual({ workspace_id: 42, origin: 'template' })
        expect(posthog.groupIdentify).not.toHaveBeenCalled()
    })
})
