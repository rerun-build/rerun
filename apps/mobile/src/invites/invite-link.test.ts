import { act, renderHook } from '@testing-library/react-native'

import { redirectSystemPath } from '@/app/+native-intent'

import { forgetInvite, isSameServer, usePendingInvite } from './invite-link'

const TOKEN = '3f6c2a1e-8b4d-4c0e-9a7f-1d2e3f4a5b6c'

async function held(path: string) {
    const routed = redirectSystemPath({ path, initial: true })
    const { result, unmount } = await renderHook(() => usePendingInvite())
    const invite = result.current
    await act(() => {
        if (invite) forgetInvite(invite.id)
    })
    unmount()
    return { routed, invite }
}

describe('an invitation link', () => {
    it.each([`rerun://invite/${TOKEN}`, `/invite/${TOKEN}`, `rerun://invite/${TOKEN.toUpperCase()}?from=mail`])('waits to be accepted instead of being routed: %s', async path => {
        const { routed, invite } = await held(path)
        expect(routed).toBeNull()
        expect(invite).toMatchObject({ token: TOKEN, server: null })
    })

    it('keeps the server the invitation was opened at', async () => {
        const { invite } = await held(`rerun://invite/${TOKEN}?server=${encodeURIComponent('https://acme.rerun.build')}`)
        expect(invite).toMatchObject({ token: TOKEN, server: 'https://acme.rerun.build' })
    })

    it.each(['javascript:alert(1)', 'not a url'])('ignores a server that is not a web address: %s', async server => {
        const { invite } = await held(`rerun://invite/${TOKEN}?server=${encodeURIComponent(server)}`)
        expect(invite).toMatchObject({ token: TOKEN, server: null })
    })

    it.each(['rerun://invite/not-a-token', `rerun://invite/${TOKEN}/extra`, '/chat/last'])('leaves any other link to the router: %s', async path => {
        const { invite } = await held(path)
        expect(invite).toBeNull()
    })
})

describe('isSameServer', () => {
    it('compares origins only', () => {
        expect(isSameServer('https://app.rerun.build', 'https://app.rerun.build/')).toBe(true)
        expect(isSameServer('https://acme.rerun.build', 'https://app.rerun.build')).toBe(false)
        expect(isSameServer('http://192.168.1.20:3000', 'http://192.168.1.20:3000')).toBe(true)
    })
})
