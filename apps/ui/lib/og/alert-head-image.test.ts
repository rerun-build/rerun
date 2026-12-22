import { ALERT_HEAD_HEIGHT, ART_VERSION, SCENE_WIDTH } from '@rerun/emails'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ALERT_HEAD_SIZE, type AlertHead } from './alert-head'
import { alertHeadUrl, readAlertHeadRequest, signedAlertHeadQuery } from './alert-head-image'

beforeEach(() => vi.stubEnv('BOARD_IMAGE_SECRET', 'test-board-image-secret'))
afterEach(() => vi.unstubAllEnvs())

const CHATGPT: AlertHead = { subject: { provider: 'codex' }, state: 'signedOut' }
const HUBSPOT: AlertHead = { subject: { app: 'hubspot' }, state: 'signedOut' }
const FAILED: AlertHead = { subject: null, state: 'failed' }

const searchOf = (url: string) => new URL(url).searchParams

describe('alertHeadUrl', () => {
    it('is captured at the frame the email shows it in', () => {
        expect(ALERT_HEAD_SIZE).toEqual({ width: SCENE_WIDTH, height: ALERT_HEAD_HEIGHT })
    })

    it('reads back the account, the app or the state alone', () => {
        for (const head of [CHATGPT, HUBSPOT, FAILED]) {
            const url = alertHeadUrl(head, { dir: 'ltr' }, 'https://app.test')
            expect(url.startsWith('https://app.test/og/alert-head?')).toBe(true)
            expect(readAlertHeadRequest(searchOf(url))).toMatchObject({ ...head, dir: 'ltr', workspaceId: undefined })
        }
    })

    it('carries the version of the art, a direction, and a workspace only when it is given one', () => {
        const shared = searchOf(alertHeadUrl(CHATGPT, { dir: 'rtl' }, 'https://app.test'))
        const branded = searchOf(alertHeadUrl(CHATGPT, { dir: 'ltr', workspaceId: 42 }, 'https://app.test'))

        expect([shared.get('v'), shared.get('dir'), shared.has('ws')]).toEqual([ART_VERSION, 'rtl', false])
        expect(readAlertHeadRequest(branded)).toMatchObject({ workspaceId: 42 })
    })

    it('is the same address for every recipient of the same alert', () => {
        expect(signedAlertHeadQuery(HUBSPOT, { dir: 'ltr' })).toBe(signedAlertHeadQuery(HUBSPOT, { dir: 'ltr' }))
    })

    it('refuses anything outside its closed lists', () => {
        expect(() => signedAlertHeadQuery({ subject: { provider: 'acme' as never }, state: 'failed' }, { dir: 'ltr' })).toThrow()
        expect(() => signedAlertHeadQuery({ subject: { app: 'Hub Spot!' }, state: 'failed' }, { dir: 'ltr' })).toThrow()
        expect(() => signedAlertHeadQuery({ subject: null, state: 'broken' as never }, { dir: 'ltr' })).toThrow()
    })
})

describe('readAlertHeadRequest', () => {
    it('does not depend on the order of the parameters, and ignores what is not part of the picture', () => {
        const reversed = new URLSearchParams([...new URLSearchParams(signedAlertHeadQuery(HUBSPOT, { dir: 'ltr' }))].reverse())
        reversed.set('refresh', '1')

        expect(readAlertHeadRequest(reversed)).toMatchObject(HUBSPOT)
    })

    it('hands on a query that verifies again', () => {
        const request = readAlertHeadRequest(new URLSearchParams(signedAlertHeadQuery(FAILED, { dir: 'rtl' })))

        expect(readAlertHeadRequest(new URLSearchParams(request?.query))).toMatchObject({ ...FAILED, dir: 'rtl' })
    })

    it('rejects a missing or altered signature, and a parameter changed or added after signing', () => {
        const signed = () => new URLSearchParams(signedAlertHeadQuery(HUBSPOT, { dir: 'ltr' }))
        const unsigned = signed()
        unsigned.delete('sig')
        const altered = signed()
        altered.set('sig', `${altered.get('sig')}x`)
        const otherApp = signed()
        otherApp.set('app', 'salesforce')
        const otherWorkspace = signed()
        otherWorkspace.set('ws', '7')

        for (const search of [unsigned, altered, otherApp, otherWorkspace]) expect(readAlertHeadRequest(search)).toBeNull()
    })
})
