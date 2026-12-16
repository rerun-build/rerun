import { describe, expect, it } from 'vitest'

import { dnsRecordLines } from './dns-record-lines'

describe('dnsRecordLines', () => {
    it('writes one line per record, in order, types aligned', () => {
        const lines = dnsRecordLines([
            { type: 'CNAME', name: 'app.acme.com', value: 'edge.teamhq.cloud' },
            { type: 'TXT', name: '_verify.app.acme.com', value: 'token-1' },
        ])
        expect(lines).toBe('CNAME  app.acme.com  →  edge.teamhq.cloud\nTXT    _verify.app.acme.com  →  token-1')
    })

    it('adds the priority of an MX record', () => {
        expect(dnsRecordLines([{ type: 'MX', name: 'send.mail', value: 'feedback-smtp.eu-west-1.amazonses.com', priority: 10 }])).toBe('MX  send.mail  →  feedback-smtp.eu-west-1.amazonses.com  (priority 10)')
    })

    it('never cuts a long value', () => {
        const key = `p=${'A'.repeat(400)}`
        expect(dnsRecordLines([{ type: 'TXT', name: 'resend._domainkey.mail', value: key, priority: null }])).toContain(key)
    })
})
