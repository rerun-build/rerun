import { describe, expect, it } from 'vitest'

import { chatErrorTitle, friendlyError, withoutCreditWords, type ChatErrorCopy } from './chat-error-copy.js'
import { withoutSpending } from './chat-hitl-spend.js'
import { serializeSpendDecision } from './chat-hitl.js'

describe('a workspace without credits', () => {
    const said = (role: string, text: string) => ({ role, parts: [{ type: 'text', text }] })

    it('reads its transcript without the requests to spend nor their answers', () => {
        const spend = { type: 'dynamic-tool', toolName: 'request_spend', state: 'input-available' }
        const shown = withoutSpending([said('user', 'Find leads'), { role: 'assistant', parts: [{ type: 'text', text: 'On it' }, spend] }, said('user', serializeSpendDecision({ purpose: 'Leads', decision: 'approved' })), said('assistant', 'Done')])
        expect(shown).toEqual([said('user', 'Find leads'), said('assistant', 'On it'), said('assistant', 'Done')])
    })

    it('hides the paid data steps it once ran, and keeps every other step', () => {
        const step = (toolName: string) => ({ type: `tool-${toolName}`, toolName, state: 'output-available' })
        const text = { type: 'text', text: 'Here are three agencies' }
        const paid = ['paid_data', 'mcp__rerun__paid_data', 'paid_data_catalog', 'paid_data_read', 'leads_people_search'].map(step)
        expect(withoutSpending([{ role: 'assistant', parts: [...paid, step('web_search'), text] }])).toEqual([{ role: 'assistant', parts: [step('web_search'), text] }])
    })

    it('says a stopped run has no AI, and leaves every other error as it was', () => {
        const keys: ChatErrorCopy = key => key
        const copy = withoutCreditWords(keys)
        const budget = '402 Payment Required: {"error":"rerun_budget_exhausted"}'
        expect(chatErrorTitle('budget', budget, copy)).toBe('noAi.title')
        expect(friendlyError(budget, copy)).toBe('noAi.message')
        expect(friendlyError('boom', copy)).toBe(friendlyError('boom', keys))
    })
})
