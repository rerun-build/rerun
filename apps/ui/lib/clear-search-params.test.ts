// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { clearSearchParams } from './clear-search-params'

describe('clearSearchParams', () => {
    it('drops the panel a link opened and keeps the email it came from, which the pageview is read by', () => {
        window.history.replaceState(null, '', '/?members=1&ref=email&em=team_invite#top')
        clearSearchParams('members', 'panel')
        expect(window.location.pathname + window.location.search + window.location.hash).toBe('/?ref=email&em=team_invite#top')
    })

    it('leaves a URL that carries none of them as it is', () => {
        window.history.replaceState(null, '', '/?ref=email&em=team_invite')
        clearSearchParams('members')
        expect(window.location.search).toBe('?ref=email&em=team_invite')
    })
})
