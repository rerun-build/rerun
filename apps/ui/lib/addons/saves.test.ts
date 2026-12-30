import { describe, expect, it } from 'vitest'

import { withCoworker, withEvent, withMember, type AddonView } from '@/components/addons/addon'
import { addonChanges, addonSaveSchema } from './saves'

const ADA = { id: 'ada', name: 'Ada' }
const BOB = { id: 'bob', name: 'Bob' }

const view = (over: Partial<AddonView>): AddonView => ({ slug: 'linkedin', connected: true, accounts: [{ id: 'conn-a', name: 'Jane', status: 'connected' }, { id: 'conn-b', name: 'Joe', status: 'connected' }], coworkers: [], team: [ADA, BOB], rules: {}, cost: null, ...over })

describe('what one change of an add-on saves', () => {
    it('saves nothing when nothing moved', () => {
        const linkedin = view({ coworkers: [{ ...ADA, accountId: 'conn-a', events: ['message'] }] })
        expect(addonChanges(linkedin, { ...linkedin })).toEqual({ saves: [] })
    })

    it('saves the events of the one account they moved on', () => {
        const linkedin = view({ coworkers: [{ ...ADA, accountId: 'conn-a', events: ['message'] }, { ...ADA, accountId: 'conn-b', events: ['message'] }] })
        expect(addonChanges(linkedin, withEvent(linkedin, { id: 'ada', accountId: 'conn-b' }, 'invitationReceived', true)).saves).toEqual([{ kind: 'events', addon: 'linkedin', coworkerId: 'ada', accountId: 'conn-b', events: ['message', 'invitationReceived'] }])
    })

    it('takes a coworker off before adding another one', () => {
        const linkedin = view({ coworkers: [{ ...ADA, accountId: 'conn-a', events: ['message'] }] })
        const swapped = withMember(withMember(linkedin, ADA, false, 'conn-a'), BOB, true, 'conn-a')
        expect(addonChanges(linkedin, swapped).saves).toEqual([
            { kind: 'member', addon: 'linkedin', coworkerId: 'ada', accountId: 'conn-a', on: false },
            { kind: 'member', addon: 'linkedin', coworkerId: 'bob', accountId: 'conn-a', on: true },
        ])
    })

    it('tells the mail of a coworker switched off, on again, and its level', () => {
        const email = view({ slug: 'email', accounts: [], coworkers: [{ ...ADA, events: ['mail'], mail: 'open' }] })
        const off = withEvent(email, ADA, 'mail', false)
        expect(addonChanges(email, off).saves).toEqual([{ kind: 'mail', coworkerId: 'ada', level: 'off' }])
        expect(addonChanges(off, email).saves).toEqual([{ kind: 'mail', coworkerId: 'ada', level: 'on' }])
        expect(addonChanges(email, withCoworker(email, ADA, { mail: 'strict' })).saves).toEqual([{ kind: 'mail', coworkerId: 'ada', level: 'strict' }])
        expect(addonChanges(view({ slug: 'email', rules: { receivesMail: true } }), view({ slug: 'email', rules: { receivesMail: false } }))).toEqual({ saves: [], receivesMail: false })
    })

    it('tells every place apart from a list that names none', () => {
        const slack = view({ slug: 'slack', coworkers: [{ ...ADA, accountId: 'conn-a', events: ['dm'], places: null }] })
        const none = withCoworker(slack, { id: 'ada', accountId: 'conn-a' }, { places: [] })
        expect(addonChanges(slack, none).saves).toEqual([{ kind: 'places', coworkerId: 'ada', accountId: 'conn-a', places: [] }])
        expect(addonChanges(none, slack).saves).toEqual([{ kind: 'places', coworkerId: 'ada', accountId: 'conn-a', places: null }])
    })

    it('switches Ask before posting on every account of the add-on', () => {
        const before = view({ rules: { askBeforePosting: false } })
        const saves = addonChanges(before, { ...before, rules: { askBeforePosting: true } }).saves
        expect(saves).toEqual([
            { kind: 'askBeforePosting', addon: 'linkedin', accountId: 'conn-a', on: true },
            { kind: 'askBeforePosting', addon: 'linkedin', accountId: 'conn-b', on: true },
        ])
        for (const save of saves) expect(addonSaveSchema.parse(save)).toEqual(save)
    })
})
