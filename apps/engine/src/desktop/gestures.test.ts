import { describe, expect, it } from 'vitest'
import type { FieldSet, Pressed } from './gesture-watch.js'
import { createGestureLog } from './gestures.js'

const PAGE = 1

function person() {
    const log = createGestureLog()
    let presses = 0
    const press = (name: string, extra: Partial<Pressed> = {}) => {
        const n = ++presses
        log.gesture(PAGE, { type: 'press', n, name, selector: `[name=${name}]`, popups: [], asksSignIn: false, ...extra })
        return n
    }
    const click = (name: string, extra: Partial<Pressed> = {}) => {
        const n = press(name, extra)
        log.gesture(PAGE, { type: 'done', n })
        return n
    }
    const set = (name: string, value: string, extra: Partial<FieldSet> = {}) => log.gesture(PAGE, { type: 'field', kind: 'text', name, selector: `[name=${name}]`, value, popups: [], asksSignIn: false, ...extra })
    const steps = () => log.steps().map(step => [step.kind, step.target, ...('value' in step ? [step.value] : []), ...(step.signIn ? ['signs in'] : [])])
    return { log, press, click, set, steps }
}

const SIGNING_IN = { asksSignIn: true }
const secret = { kind: 'secret', ...SIGNING_IN } as const

describe('what a person did, as steps', () => {
    it('marks what signs in, and nothing after it', () => {
        const { log, click, set, steps } = person()
        log.opened('https://www.site.example/')
        set('Email', 'office@site.example', SIGNING_IN)
        set('Password', '', secret)
        click('Sign in', SIGNING_IN)
        log.sentAway(PAGE)
        click('New event')
        expect(steps()).toEqual([['open', 'site.example'], ['fill', 'Email', 'office@site.example', 'signs in'], ['secret', 'Password', 'signs in'], ['click', 'Sign in', 'signs in'], ['click', 'New event']])
    })

    it('takes a password after more fields than a sign-in has for a part of the task', () => {
        const { log, click, set, steps } = person()
        log.opened('https://site.example/join')
        for (const name of ['First name', 'Last name', 'Email']) set(name, name, SIGNING_IN)
        set('Password', '', secret)
        click('Create my account', SIGNING_IN)
        expect(steps().flat()).not.toContain('signs in')
    })

    it('never takes a card for a sign-in, however short the form', () => {
        const { log, click, set, steps } = person()
        log.opened('https://site.example/pay')
        set('Amount', '40')
        set('Card number', '', { kind: 'secret', card: true })
        click('Pay')
        expect(steps()).toEqual([['open', 'site.example'], ['fill', 'Amount', '40'], ['secret', 'Card number'], ['click', 'Pay']])
    })

    it('writes down an address the person goes to, not the page a button leads to', () => {
        const { log, press, click, steps } = person()
        log.opened('https://site.example/')
        click('Save')
        log.sentAway(PAGE)
        press('Next')
        log.sentAway(PAGE)
        log.opened('https://other.example/new')
        expect(steps()).toEqual([['open', 'site.example'], ['click', 'Save'], ['click', 'Next'], ['open', 'other.example']])
    })

    it('keeps the press a page tells once it has left, and still waits for the finger on the next one', () => {
        const { log, press, steps } = person()
        log.opened('https://site.example/')
        log.sentAway(PAGE)
        press('Create')
        log.gesture(PAGE + 1, { type: 'press', n: 1, name: 'Slipped off', selector: 'a', popups: [], asksSignIn: false })
        expect(steps()).toEqual([['open', 'site.example'], ['click', 'Create']])
    })

    it('ends the sign-in when the person goes elsewhere', () => {
        const { log, set, steps } = person()
        log.opened('https://site.example/')
        set('Password', '', secret)
        log.opened('https://site.example/new')
        expect(steps()).toEqual([['open', 'site.example'], ['secret', 'Password', 'signs in'], ['open', 'site.example']])
    })

    it('folds the clicks of a calendar into the date they pick', () => {
        const { log, click, set, steps } = person()
        const opening = click('Pick a date')
        log.gesture(PAGE, { type: 'opened', n: opening, popups: [7] })
        click('Next month', { popups: [7] })
        const day = click('12', { popups: [7] })
        set('Starts', 'Feb 12, 2027', { by: day, popups: [7] })
        expect(steps()).toEqual([['fill', 'Starts', 'Feb 12, 2027']])
    })

    it('keeps what a field holds in the end, unless something was pressed in between', () => {
        const { click, set, steps } = person()
        set('Name', 'Al')
        set('Room', 'Blue')
        set('Name', 'Alex')
        click('Check')
        set('Name', 'Alexa')
        expect(steps()).toEqual([['fill', 'Room', 'Blue'], ['fill', 'Name', 'Alex'], ['click', 'Check'], ['fill', 'Name', 'Alexa']])
    })
})
