import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { addonsOf, addonsWaking, type AddonView } from './addon'

const NORA = 'nora'
const addon = (slug: AddonView['slug'], over: Partial<AddonView> = {}): AddonView => ({ slug, connected: true, accounts: [], coworkers: [], team: [], rules: {}, cost: null, ...over })
const held = [{ id: NORA, name: 'Nora', events: [] }]
const slugs = (addons: AddonView[]) => addons.map(({ slug }) => slug)

describe('the add-ons of one coworker', () => {
    it('are the ones it holds, once the machine answered', () => {
        const addons = [addon('linkedin', { coworkers: held }), addon('whatsapp'), addon('email', { coworkers: held }), addon('meetings', { coworkers: held, machine: 'off' }), addon('slack', { connected: false })]
        expect(slugs(addonsOf(addons, NORA))).toEqual(['linkedin', 'email'])
    })
})

describe('the add-ons that may wake a coworker', () => {
    const addons = [addon('linkedin'), addon('slack', { connected: false }), addon('telegram'), addon('x')]

    it('are the ones with events, connected or not', () => {
        expect(slugs(addonsWaking(addons, NORA))).toEqual(['linkedin', 'slack', 'telegram'])
    })

    it('leave the Chief of Staff the Slack app it already holds, and offer it no other', () => {
        expect(slugs(addonsWaking(addons, FOREMAN_AGENT_ID))).toEqual(['linkedin'])
        const own = [{ id: FOREMAN_AGENT_ID, name: 'Chief of Staff', events: [] }]
        expect(slugs(addonsWaking([addon('slack', { coworkers: own }), addon('telegram')], FOREMAN_AGENT_ID))).toEqual(['slack'])
    })
})
