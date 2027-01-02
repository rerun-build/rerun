import { describe, expect, it } from 'vitest'

import { withCoworker, withEvent, withMailLevel, withMailLevelForAll, withMailLevelsBack, withMember, type AddonView } from '@/components/addons/addon'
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
        expect(addonChanges(off, withEvent(off, ADA, 'mail', true)).saves).toEqual([{ kind: 'mail', coworkerId: 'ada', level: 'open' }])
        expect(addonChanges(email, withCoworker(email, ADA, { mail: 'strict' })).saves).toEqual([{ kind: 'mail', coworkerId: 'ada', level: 'strict' }])
        expect(addonChanges(view({ slug: 'email', rules: { receivesMail: true } }), view({ slug: 'email', rules: { receivesMail: false } }))).toEqual({ saves: [], receivesMail: false })
    })

    it('saves the level picked on an address that was off, not the one it had before', () => {
        const email = view({ slug: 'email', accounts: [], coworkers: [{ ...ADA, events: [], mail: 'strict' }] })
        expect(addonChanges(email, withMailLevel(email, ADA, 'open')).saves).toEqual([{ kind: 'mail', coworkerId: 'ada', level: 'open' }])
        expect(addonChanges(email, withMailLevel(email, ADA, 'strict')).saves).toEqual([{ kind: 'mail', coworkerId: 'ada', level: 'strict' }])
        expect(addonChanges(email, withMailLevel(email, ADA, 'off')).saves).toEqual([])
    })

    it('saves the level of several coworkers in one go, those already on it and those locked left out', () => {
        const email = view({ slug: 'email', accounts: [], coworkers: [{ ...ADA, events: [], mail: 'open' }, { ...BOB, events: ['mail'], mail: 'open' }, { id: 'cleo', name: 'Cleo', events: ['mail'], mail: 'strict' }, { id: 'dan', name: 'Dan', events: ['mail'], mail: 'open', locked: true }] })
        const { saves } = addonChanges(email, withMailLevelForAll(email, 'strict'))
        expect(saves).toEqual([{ kind: 'mailLevels', levels: [{ coworkerId: 'ada', level: 'strict' }, { coworkerId: 'bob', level: 'strict' }] }])
        expect(addonSaveSchema.parse(saves[0])).toEqual(saves[0])
    })

    it('gives an address that was off its remembered level back before switching it off again', () => {
        const email = view({ slug: 'email', accounts: [], coworkers: [{ ...ADA, events: [], mail: 'strict' }] })
        const open = withMailLevelForAll(email, 'open')
        expect(addonChanges(open, withMailLevelsBack(open, email, 'open')).saves).toEqual([
            { kind: 'mail', coworkerId: 'ada', level: 'strict' },
            { kind: 'mail', coworkerId: 'ada', level: 'off' },
        ])
    })

    it('never names a coworker twice in one go, since the hub tries them side by side', () => {
        const email = view({ slug: 'email', accounts: [], coworkers: [{ ...ADA, events: [], mail: 'strict' }, { ...BOB, events: ['mail'], mail: 'strict' }, { id: 'cleo', name: 'Cleo', events: [], mail: 'strict' }, { id: 'dan', name: 'Dan', events: [], mail: 'open' }] })
        const open = withMailLevelForAll(email, 'open')
        expect(addonChanges(open, withMailLevelsBack(open, email, 'open')).saves).toEqual([
            { kind: 'mailLevels', levels: [{ coworkerId: 'ada', level: 'strict' }, { coworkerId: 'bob', level: 'strict' }, { coworkerId: 'cleo', level: 'strict' }, { coworkerId: 'dan', level: 'off' }] },
            { kind: 'mailLevels', levels: [{ coworkerId: 'ada', level: 'off' }, { coworkerId: 'cleo', level: 'off' }] },
        ])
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
