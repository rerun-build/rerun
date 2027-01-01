import { describe, expect, it } from 'vitest'

import { currentStepOf, promptHelps, setupStepsOf, stepsOver, type OrganizationSetup } from './setup'

const fresh: OrganizationSetup = { brand: false, domain: 'none', client: { state: 'none' }, expert: { listing: 'incomplete', started: false, coverUrl: '' } }
const states = (setup: Partial<OrganizationSetup>) => setupStepsOf({ ...fresh, ...setup }).map(step => step.state)

describe('the steps of Getting started', () => {
    it('starts with the brand', () => {
        const steps = setupStepsOf(fresh)
        expect(steps.map(step => step.id)).toEqual(['brand', 'domain', 'client', 'expert'])
        expect(currentStepOf(steps)).toBe('brand')
        expect(stepsOver(steps)).toBe(0)
    })

    it('has no domain step where organizations get no address', () => {
        expect(setupStepsOf({ ...fresh, domain: null }).map(step => step.id)).toEqual(['brand', 'client', 'expert'])
    })

    it('puts a client left without its card before anything else', () => {
        const steps = setupStepsOf({ ...fresh, client: { state: 'waiting', name: 'Acme' } })
        expect(currentStepOf(steps)).toBe('client')
    })

    it('passes over a domain being checked, and counts one left for later', () => {
        const checking = setupStepsOf({ ...fresh, brand: true, domain: 'waiting' })
        expect(currentStepOf(checking)).toBe('client')
        expect(stepsOver(checking)).toBe(1)
        expect(stepsOver(setupStepsOf({ ...fresh, brand: true, domain: 'skipped' }))).toBe(2)
    })

    it.each(['live', 'waitingPlan', 'onRequest', 'off', 'late', 'declined'] as const)('takes a profile %s as done', listing => {
        expect(states({ expert: { listing, started: true, coverUrl: '' } }).at(-1)).toBe('done')
    })

    it('offers the prompt only for what it can still set', () => {
        expect(promptHelps(setupStepsOf(fresh))).toBe(true)
        expect(promptHelps(setupStepsOf({ ...fresh, brand: true, domain: 'waiting' }))).toBe(false)
        expect(promptHelps(setupStepsOf({ ...fresh, brand: true, domain: null }))).toBe(false)
    })
})
