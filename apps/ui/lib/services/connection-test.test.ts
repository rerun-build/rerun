import { describe, expect, it } from 'vitest'

import { judgeConnection, looksMasked, problemOf, problemOfErrorCode } from './connection-test'

const failing = (error: string) => ({ name: 'acme', status: 'error' as const, toolCount: 0, error })

describe('looksMasked', () => {
    it.each(['••••••••abcd', 'sk-…abcd', '●●●●'])('reads %s as a masked key', value => expect(looksMasked(value)).toBe(true))
    it.each(['sk_live_51abcDEF', 'Bearer 1/8c2f04e9b7d1', 'clé-é'])('takes %s as a real one', value => expect(looksMasked(value)).toBe(false))
})

describe('problemOf', () => {
    it.each([
        ['Unauthorized (HTTP 401)', 'rejected'],
        ['Streamable HTTP error: forbidden (HTTP 403)', 'forbidden'],
        ['no answer within 15s', 'outage'],
        ['Streamable HTTP error: Service Unavailable (HTTP 503)', 'outage'],
        ['Streamable HTTP error: Error POSTing to endpoint: Too Many Requests (HTTP 429)', 'outage'],
        ['Streamable HTTP error: Error POSTing to endpoint: Request Timeout (HTTP 408)', 'outage'],
        ['Streamable HTTP error: Error POSTing to endpoint: error code: 522 (HTTP 522)', 'outage'],
        ['Cannot convert argument to a ByteString because the character at index 7 has a value of 8226', 'masked'],
        ['Streamable HTTP error: bad request (HTTP 400)', 'failed'],
    ])('reads "%s" as %s', (error, problem) => expect(problemOf(failing(error), false)).toBe(problem))

    it('blames the address a person typed, never the one of a catalog app', () => {
        expect(problemOf(failing('fetch failed (ENOTFOUND)'), true)).toBe('unreachable')
        expect(problemOf(failing('Not Found (HTTP 404)'), true)).toBe('unreachable')
        expect(problemOf(failing('fetch failed (ENOTFOUND)'), false)).toBe('outage')
    })

    it('reads a sign-in the server asks for as a refused key', () => {
        expect(problemOf({ name: 'acme', status: 'needs_auth', toolCount: 0 }, false)).toBe('rejected')
    })

    // What a box got from intermak.net and public-api.finary.com on 15/12/2026 (RER-1168), cut short.
    const cloudflareChallenge =
        'Streamable HTTP error: Error POSTing to endpoint: <!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title></head><body><noscript>Enable JavaScript and cookies to continue</noscript><script>window._cf_chl_opt = {cType: \'managed\'};a.src = \'/cdn-cgi/challenge-platform/h/g/orchestrate/chl_page/v1\'</script></body></html> (HTTP 403)'

    it('reads the bot challenge of Cloudflare as a server that blocks Rerun, never as a key', () => {
        expect(problemOf(failing(cloudflareChallenge), true)).toBe('blocked')
        expect(problemOf(failing(cloudflareChallenge), false)).toBe('blocked')
    })

    // Cloudflare puts this script on ordinary pages too, error pages included (discord.com, g2.com).
    const pageWithCloudflareScript = (status: number) =>
        `Streamable HTTP error: Error POSTing to endpoint: <!DOCTYPE html><html><head><title>Not here</title></head><body><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></body></html> (HTTP ${status})`

    it('reads an ordinary page of a site behind Cloudflare by its status, never as a block', () => {
        expect(problemOf(failing(pageWithCloudflareScript(404)), true)).toBe('unreachable')
        expect(problemOf(failing(pageWithCloudflareScript(401)), true)).toBe('rejected')
        expect(problemOf(failing(pageWithCloudflareScript(403)), true)).toBe('forbidden')
    })
})

describe('judgeConnection', () => {
    const urls = { acme: 'https://mcp.acme.test/mcp', other: 'https://other.test/mcp' }

    it('adds up the tools of every server that passed', () => {
        expect(
            judgeConnection(
                [
                    { name: 'acme', status: 'connected', toolCount: 9 },
                    { name: 'other', status: 'connected', toolCount: 3 },
                ],
                urls,
                false,
            ),
        ).toEqual({ outcome: 'passed', host: 'mcp.acme.test', toolCount: 12 })
    })

    it('lists the tools of every server, a list an older engine leaves out', () => {
        const passed = judgeConnection(
            [
                { name: 'acme', status: 'connected', toolCount: 1, tools: [{ name: 'list_deals', reads: true }] },
                { name: 'other', status: 'connected', toolCount: 1, tools: [{ name: 'send_email', reads: false }] },
            ],
            urls,
            false,
        )
        expect(passed).toMatchObject({ tools: [{ name: 'list_deals', reads: true }, { name: 'send_email', reads: false }] })
        expect(judgeConnection([{ name: 'acme', status: 'connected', toolCount: 4 }], urls, false)).not.toHaveProperty('tools')
    })

    it('puts a refusal ahead of an outage', () => {
        expect(judgeConnection([failing('no answer within 15s'), { ...failing('Unauthorized (HTTP 401)'), name: 'other' }], urls, false)).toMatchObject({ outcome: 'refused', problem: 'rejected', host: 'other.test' })
    })

    it('keeps the key through an outage', () => {
        expect(judgeConnection([failing('no answer within 15s')], urls, false)).toEqual({ outcome: 'outage', host: 'mcp.acme.test' })
    })
})

describe('problemOfErrorCode', () => {
    it('finds the step a refusal came back with', () => {
        expect(problemOfErrorCode('serviceUnreachable')).toBe('unreachable')
        expect(problemOfErrorCode('serviceBlocked')).toBe('blocked')
        expect(problemOfErrorCode('generic')).toBeNull()
        expect(problemOfErrorCode(undefined)).toBeNull()
    })
})
