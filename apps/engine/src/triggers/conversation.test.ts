import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-trigger-conversations-'))

const { describe, expect, it } = await import('vitest')
const { conversationKeyOf, conversationSessionId, rememberConversation } = await import('./conversation.js')

const fire = (payload: unknown) => ({ token: 't', method: 'POST' as const, query: '', contentType: 'application/json', body: typeof payload === 'string' ? payload : JSON.stringify(payload), bodyBytes: 0, headers: {} })
const GITHUB = '{repository.full_name}#{issue.number|pull_request.number}'

describe('conversationKeyOf', () => {
    it('names a GitHub issue, a comment on it and a pull request by repository and number', () => {
        expect(conversationKeyOf(GITHUB, fire({ action: 'opened', repository: { full_name: 'acme/api' }, issue: { number: 123 } }))).toBe('acme/api#123')
        expect(conversationKeyOf(GITHUB, fire({ action: 'created', repository: { full_name: 'acme/api' }, issue: { number: 123 }, comment: { body: 'hi' } }))).toBe('acme/api#123')
        expect(conversationKeyOf(GITHUB, fire({ action: 'opened', repository: { full_name: 'acme/api' }, pull_request: { number: 9 } }))).toBe('acme/api#9')
    })

    it('reads an item of a list', () => {
        const run = { workflow_run: { conclusion: 'failure', pull_requests: [{ number: 9 }] }, repository: { full_name: 'acme/api' } }
        expect(conversationKeyOf('{repository.full_name}#{workflow_run.pull_requests.0.number}', fire(run))).toBe('acme/api#9')
    })

    it('keeps the same number in two repositories apart', () => {
        const a = conversationKeyOf(GITHUB, fire({ repository: { full_name: 'acme/api' }, issue: { number: 1 } }))
        const b = conversationKeyOf(GITHUB, fire({ repository: { full_name: 'acme/web' }, issue: { number: 1 } }))
        expect(a).not.toBe(b)
    })

    it('gives no key when a field is missing, empty or not a plain value, or the body is not JSON', () => {
        expect(conversationKeyOf(GITHUB, fire({ repository: { full_name: 'acme/api' } }))).toBeNull()
        expect(conversationKeyOf(GITHUB, fire({ repository: { full_name: ' ' }, issue: { number: 1 } }))).toBeNull()
        expect(conversationKeyOf('{issue}', fire({ issue: { number: 1 } }))).toBeNull()
        expect(conversationKeyOf(GITHUB, fire('action=opened'))).toBeNull()
        expect(conversationKeyOf(GITHUB, fire(''))).toBeNull()
    })

    it('cuts a key at 200 characters', () => {
        expect(conversationKeyOf('{title}', fire({ title: 'x'.repeat(300) }))).toHaveLength(200)
    })
})

describe('trigger conversations', () => {
    it('remembers the conversation of a key, and writes a new one over it', async () => {
        expect(await conversationSessionId('agent', 'acme/api#1')).toBeNull()
        await rememberConversation('agent', 'acme/api#1', 's1')
        expect(await conversationSessionId('agent', 'acme/api#1')).toBe('s1')
        await rememberConversation('agent', 'acme/api#1', 's2')
        expect(await conversationSessionId('agent', 'acme/api#1')).toBe('s2')
        expect(await conversationSessionId('other', 'acme/api#1')).toBeNull()
    })
})
