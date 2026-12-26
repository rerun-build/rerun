import { describe, expect, it } from 'vitest'
import { answerIndexOf, telegramCardOf } from './cards'

const base = { toolCallId: 'toolu_1', summary: 'Waiting on you', conversationUrl: 'https://app.acme.test/?agent=a&s=c', brandName: 'Acme' }

describe('telegramCardOf', () => {
    it('gives a question with one choice a button per option, and remembers the options', () => {
        const card = telegramCardOf({ ...base, toolName: 'ask_user', input: { questions: [{ question: 'Which slot?', options: [{ label: 'Monday 10:00' }, { label: 'Tuesday 14:00' }] }] } })
        expect(card?.html).toContain('<b>Which slot?</b>')
        expect(card?.keyboard).toEqual([[{ text: 'Monday 10:00', callback_data: 'q:0' }], [{ text: 'Tuesday 14:00', callback_data: 'q:1' }], [{ text: 'Open in Acme', url: base.conversationUrl }]])
        expect(card?.question).toEqual({ toolCallId: 'toolu_1', options: ['Monday 10:00', 'Tuesday 14:00'] })
    })

    it('sends an approval to the app: Telegram does not say who clicks', () => {
        const card = telegramCardOf({ ...base, toolName: 'request_approval', input: { approvals: [{ action: 'Send the offer to **Acme**' }] } })
        expect(card?.html).toContain('<b>I need an approval</b>')
        expect(card?.html).toContain('<b>Acme</b>')
        expect(card?.keyboard).toEqual([[{ text: 'Open in Acme', url: base.conversationUrl }]])
        expect(card?.question).toBeUndefined()
    })

    it('leaves the link out on a hub Telegram cannot open, and ignores what is no card', () => {
        const card = telegramCardOf({ ...base, conversationUrl: 'http://localhost:3000/?agent=a', toolName: 'request_approval', input: { approvals: [{ action: 'Send' }] } })
        expect(card?.keyboard).toEqual([])
        expect(telegramCardOf({ ...base, toolName: 'fs_read', input: {} })).toBeNull()
    })
})

describe('answerIndexOf', () => {
    it('reads only the choices of our buttons', () => {
        expect(answerIndexOf('q:1')).toBe(1)
        expect(answerIndexOf('q:9')).toBeNull()
        expect(answerIndexOf('x:1')).toBeNull()
        expect(answerIndexOf(undefined)).toBeNull()
    })
})
