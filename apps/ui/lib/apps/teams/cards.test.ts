import { describe, expect, it } from 'vitest'
import { answeredCard, openCardAction, teamsCardOf, type CardAction, type CardSealer } from './cards'

const sealer: CardSealer = { seal: text => Buffer.from(text).toString('base64'), open: sealed => Buffer.from(sealed, 'base64').toString() }
const place = { toolCallId: 'call-1', summary: 'Send the offer', conversationId: 'row-1', conversationUrl: 'https://app.rerun.test/?agent=a', brandName: 'Nordlys' }

type Button = { type: string; title: string; verb?: string; url?: string; data?: { sealed: string } }
const buttonsOf = (card: ReturnType<typeof teamsCardOf>) => (card?.content as { actions?: Button[] }).actions ?? []
const clicked = (button: Button) => openCardAction({ action: { verb: button.verb, data: button.data } }, sealer)

describe('teamsCardOf', () => {
    it('asks for an approval with two buttons and the way to the app', () => {
        const card = teamsCardOf({ ...place, toolName: 'request_approval', input: { action: 'Send the offer', detail: 'To Acme' } }, sealer)
        const buttons = buttonsOf(card)
        expect(buttons.map(button => button.title)).toEqual(['Approve', 'Deny', 'Open in Nordlys'])
        expect(clicked(buttons[0])).toMatchObject({ conversationId: 'row-1', toolCallId: 'call-1', kind: 'approval', decision: 'approve' })
        expect(clicked(buttons[1])).toMatchObject({ decision: 'deny' })
        expect(JSON.stringify(card)).toContain('Send the offer')
    })

    it('is null for a notification that asks nothing', () => {
        expect(teamsCardOf({ ...place, toolName: 'read_file', input: {} }, sealer)).toBeNull()
    })
})

describe('openCardAction', () => {
    it('opens nothing it did not seal', () => {
        const refusing: CardSealer = { ...sealer, open: () => { throw new Error('not ours') } }
        expect(openCardAction({ action: { verb: 'answer', data: { sealed: 'forged' } } }, refusing)).toBeNull()
        expect(openCardAction({ action: { verb: 'other', data: { sealed: 'x' } } }, sealer)).toBeNull()
        expect(openCardAction(undefined, sealer)).toBeNull()
    })
})

describe('answeredCard', () => {
    it('keeps what was asked, says who answered, and has no button left', () => {
        const action: CardAction = { conversationId: 'row-1', toolCallId: 'call-1', kind: 'approval', decision: 'approve', shown: 'Send the offer' }
        const card = JSON.stringify(answeredCard(action, 'Paul'))
        expect(card).toContain('Send the offer')
        expect(card).toContain('Approved by Paul')
        expect(card).not.toContain('"actions"')
        expect(JSON.stringify(answeredCard({ ...action, decision: 'answer', answer: 'Blue' }, 'Paul'))).toContain('Answered by Paul: **Blue**')
    })
})
