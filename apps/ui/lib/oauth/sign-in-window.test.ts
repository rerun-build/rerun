// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'

import { readSignInSearch, rememberSignInService, SIGN_IN_OUTCOME_KEY, signInSettledPath, signInWaitingPath, storedSignInOutcome, storedSignInService } from './sign-in-window'

const searchOf = (path: string) => Object.fromEntries(new URL(path, 'https://app.test').searchParams)

describe('readSignInSearch', () => {
    it('reads back the app the window was opened for', () => {
        const service = { name: 'Gmail', icon: '/services/gmail.png', category: 'productivity' }
        expect(readSignInSearch(searchOf(signInWaitingPath(service)))).toEqual({ service, settled: null })
    })

    it('reads how it went, and nothing else, from the address it ends on', () => {
        expect(readSignInSearch(searchOf(signInSettledPath('connected')))).toEqual({ service: null, settled: 'connected' })
        expect(readSignInSearch({ result: 'failed', reason: 'Call this number' })).toEqual({ service: null, settled: 'failed' })
        expect(readSignInSearch({ result: 'anything' }).settled).toBeNull()
    })

    it('drops an icon that is not a logo of the app, an unknown category and a repeated name', () => {
        expect(readSignInSearch({ name: 'Gmail', icon: 'javascript:alert(1)', category: 'nope' }).service).toEqual({ name: 'Gmail', icon: null, category: undefined })
        expect(readSignInSearch({ name: ['a', 'b'] }).service).toBeNull()
    })

    it('cuts a name made to fill the window', () => {
        expect(readSignInSearch({ name: 'x'.repeat(500) }).service?.name).toHaveLength(120)
    })
})

describe('what the window remembers', () => {
    beforeEach(() => window.sessionStorage.clear())

    it('forgets the outcome of the sign-in before it', () => {
        window.sessionStorage.setItem(SIGN_IN_OUTCOME_KEY, JSON.stringify({ state: 'failed', reason: 'access_denied' }))
        rememberSignInService(window.sessionStorage, { name: 'Notion', icon: null })
        expect(storedSignInService()).toEqual({ name: 'Notion', icon: null })
        expect(storedSignInOutcome('failed')).toEqual({ state: 'failed', reason: '' })
    })

    it('ignores an outcome that is not the one its address names', () => {
        window.sessionStorage.setItem(SIGN_IN_OUTCOME_KEY, JSON.stringify({ state: 'connected', account: 'me@acme.test' }))
        expect(storedSignInOutcome('connected')).toEqual({ state: 'connected', account: 'me@acme.test' })
        expect(storedSignInOutcome('failed')).toEqual({ state: 'failed', reason: '' })
    })

    it('knows no app when nothing, or something unreadable, was kept', () => {
        expect(storedSignInService()).toBeNull()
        rememberSignInService(window.sessionStorage, { name: 'Notion', icon: null })
        window.sessionStorage.setItem(window.sessionStorage.key(0)!, '{')
        expect(storedSignInService()).toBeNull()
    })
})
