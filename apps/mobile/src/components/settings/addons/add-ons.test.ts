import type { AddonSummary } from '@rerun/contracts'

import { mergeAddOns, withEvent, withMember } from './add-ons'

const addOn = (slug: AddonSummary['slug'], extra: Partial<AddonSummary> = {}): AddonSummary => ({ slug, connected: true, machine: null, accounts: [], everyCoworker: false, coworkers: [], team: [], receivesMail: null, cost: null, ...extra })
const row = (id: string, accountId: string | null, events: AddonSummary['coworkers'][number]['events'] = []) => ({ id, name: id, locked: false, accountId, detail: null, events, unreached: false })

const HUB = [addOn('linkedin'), addOn('meetings', { machine: 'loading' }), addOn('x', { machine: 'loading' })]

describe('the add-ons read in two goes', () => {
    it('puts the machine’s in the place kept for them, and drops the one it does not know', () => {
        const merged = mergeAddOns(HUB, [addOn('x', { connected: false })], false)
        expect(merged.map(({ slug, machine }) => [slug, machine])).toEqual([['linkedin', null], ['x', null]])
    })

    it('greys them when the machine does not answer', () => {
        expect(mergeAddOns(HUB, null, false).map(({ machine }) => machine)).toEqual([null, 'loading', 'loading'])
        expect(mergeAddOns(HUB, null, true).map(({ machine }) => machine)).toEqual([null, 'off', 'off'])
    })
})

describe('a change made on the phone', () => {
    it('moves one event of one coworker, on the account it was made for', () => {
        const linkedin = addOn('linkedin', { coworkers: [row('nora', 'a', ['message']), row('nora', 'b', ['message'])] })
        const next = withEvent(linkedin, linkedin.coworkers[1], 'invitationReceived', true)
        expect(next.coworkers.map(coworker => coworker.events)).toEqual([['message'], ['message', 'invitationReceived']])
        expect(withEvent(next, next.coworkers[1], 'message', false).coworkers[1].events).toEqual(['invitationReceived'])
    })

    it('adds a coworker that wakes on nothing yet, and takes it back', () => {
        const linkedin = addOn('linkedin', { coworkers: [row('nora', 'a', ['message'])] })
        const joined = withMember(linkedin, { id: 'scout', name: 'Scout', locked: false }, 'a', true)
        expect(joined.coworkers.map(({ id, events }) => [id, events])).toEqual([['nora', ['message']], ['scout', []]])
        expect(withMember(joined, { id: 'nora', name: 'Nora', locked: false }, 'a', false).coworkers.map(({ id }) => id)).toEqual(['scout'])
    })
})
