import { describe, expect, it } from 'vitest'
import { brainPageAccessOf, readsBrainPage, toggleBrainPageReader } from './brain-access.js'

const hrAndTom = { members: ['u-tom'], boxes: ['box-hr'], coworkers: ['agent-scout'] }
const payroll = { id: 'agent-payroll', spaceId: 'box-hr' }
const closer = { id: 'agent-closer', spaceId: 'box-sales' }
const scout = { id: 'agent-scout', spaceId: 'box-sales' }
const lea = { id: 'u-lea', all: false, boxes: ['box-hr'] }
const tom = { id: 'u-tom', all: false, boxes: ['box-sales'] }
const sara = { id: 'u-sara', all: false, boxes: ['box-sales'] }
const seesEveryBox = { id: 'u-ana', all: false, boxes: 'all' as const }
const admin = { id: 'u-mike', all: true, boxes: 'all' as const }

describe('readsBrainPage', () => {
    it('opens a page of the whole workspace to every reader', () => {
        expect(readsBrainPage(null, { coworker: closer, person: sara })).toBe(true)
    })

    it('opens a reserved page to the coworkers and members named, and to those of the Boxes listed', () => {
        expect(readsBrainPage(hrAndTom, { coworker: payroll })).toBe(true)
        expect(readsBrainPage(hrAndTom, { coworker: scout })).toBe(true)
        expect(readsBrainPage(hrAndTom, { coworker: closer })).toBe(false)
        expect(readsBrainPage(hrAndTom, { person: lea })).toBe(true)
        expect(readsBrainPage(hrAndTom, { person: tom })).toBe(true)
        expect(readsBrainPage(hrAndTom, { person: sara })).toBe(false)
        expect(readsBrainPage(hrAndTom, { person: seesEveryBox })).toBe(true)
    })

    it('asks both the coworker and the person behind the run', () => {
        expect(readsBrainPage(hrAndTom, { coworker: payroll, person: sara })).toBe(false)
        expect(readsBrainPage(hrAndTom, { coworker: closer, person: lea })).toBe(false)
        expect(readsBrainPage(hrAndTom, { coworker: payroll, person: lea })).toBe(true)
    })

    it('opens every page to an admin, a page named to nobody included', () => {
        const nobody = { members: [], boxes: [], coworkers: [] }
        expect(readsBrainPage(nobody, { person: admin })).toBe(true)
        expect(readsBrainPage(nobody, { person: seesEveryBox })).toBe(false)
    })

    it('leaves the Chief of Staff on its own only the pages of the whole workspace', () => {
        const cosAlone = { coworker: { id: 'foreman', spaceId: null } }
        expect(readsBrainPage(null, cosAlone)).toBe(true)
        expect(readsBrainPage(hrAndTom, cosAlone)).toBe(false)
    })
})

describe('brainPageAccessOf', () => {
    it('reads an absent access as the whole workspace and a broken one as nobody', () => {
        expect(brainPageAccessOf(undefined)).toBeNull()
        expect(brainPageAccessOf({ members: 'u-tom' })).toEqual({ members: [], boxes: [], coworkers: [] })
        expect(brainPageAccessOf(hrAndTom)).toEqual(hrAndTom)
    })
})

describe('toggleBrainPageReader', () => {
    it('starts a page open to everyone from nobody, and unticks a reader already there', () => {
        expect(toggleBrainPageReader(null, 'boxes', 'box-hr')).toEqual({ members: [], boxes: ['box-hr'], coworkers: [] })
        expect(toggleBrainPageReader(hrAndTom, 'members', 'u-tom').members).not.toContain('u-tom')
    })
})
