import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeMicrosoft, type MicrosoftAnswer } from '@/test/fake-microsoft'
import { createBotSecret, createEntraApp, createServicePrincipal, deleteEntraApp } from './bots'
import { forgetAppTokens } from './tokens'

const NOT_IN_TENANT: MicrosoftAnswer = { status: 403, json: { error: { code: 'Authorization_RequestDenied', message: 'the backing application of the service principal being created must in the local tenant' } } }
const NOT_FOUND: MicrosoftAnswer = { status: 404, json: { error: { code: 'Request_ResourceNotFound', message: 'no such app' } } }

// Microsoft answers each of `first` in turn, then accepts.
function answersFirst(...first: MicrosoftAnswer[]) {
    return fakeMicrosoft(call => (call.url.includes('/oauth2/') ? undefined : (first.shift() ?? { json: { secretText: 's', endDateTime: '2028-12-31T00:00:00Z' } })))
}

async function settled<T>(work: Promise<T>): Promise<PromiseSettledResult<T>> {
    const [[result]] = await Promise.all([Promise.allSettled([work]), vi.runAllTimersAsync()])
    return result
}

beforeEach(() => {
    vi.useFakeTimers()
    forgetAppTokens()
})
afterEach(() => vi.useRealTimers())

describe('an app Entra does not show yet', () => {
    it('gets its account once it is visible', async () => {
        const { to } = answersFirst(NOT_IN_TENANT, NOT_FOUND, NOT_IN_TENANT)
        expect(await settled(createServicePrincipal('bot-lea'))).toMatchObject({ status: 'fulfilled' })
        expect(to('/servicePrincipals')).toHaveLength(4)
    })

    it('gets its secret once it is visible', async () => {
        answersFirst(NOT_FOUND, NOT_IN_TENANT)
        expect(await settled(createBotSecret('obj-1'))).toMatchObject({ status: 'fulfilled', value: { clientSecret: 's' } })
    })

    it('is given up on in the end, with the step that failed', async () => {
        const { to } = fakeMicrosoft(call => (call.url.includes('/servicePrincipals') ? NOT_IN_TENANT : undefined))
        expect(await settled(createServicePrincipal('bot-lea'))).toMatchObject({ status: 'rejected', reason: { status: 403, step: 'POST servicePrincipals' } })
        expect(to('/servicePrincipals')).toHaveLength(12)
    })
})

it('asks only once for an app Rerun may not create', async () => {
    const { to } = answersFirst(NOT_IN_TENANT)
    expect(await settled(createEntraApp('Léa'))).toMatchObject({ status: 'rejected', reason: { status: 403 } })
    expect(to('/applications')).toHaveLength(1)
})

describe('deleteEntraApp', () => {
    it('takes an app that is not found for gone', async () => {
        const { to } = answersFirst(NOT_FOUND)
        expect(await settled(deleteEntraApp('obj-1'))).toMatchObject({ status: 'fulfilled' })
        expect(to('/applications/obj-1', 'DELETE')).toHaveLength(1)
    })

    it('asks again for one created a moment ago', async () => {
        const { to } = answersFirst(NOT_FOUND, NOT_FOUND)
        expect(await settled(deleteEntraApp('obj-1', { justCreated: true }))).toMatchObject({ status: 'fulfilled' })
        expect(to('/applications/obj-1', 'DELETE')).toHaveLength(3)
    })

    it('does not call it gone when it never shows', async () => {
        fakeMicrosoft(call => (call.method === 'DELETE' ? NOT_FOUND : undefined))
        expect(await settled(deleteEntraApp('obj-1', { justCreated: true }))).toMatchObject({ status: 'rejected', reason: { status: 404 } })
    })
})
