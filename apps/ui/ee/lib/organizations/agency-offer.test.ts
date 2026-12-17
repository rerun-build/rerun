import { WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { agencyOfferOf, DEFAULT_START_WORKSPACES } from './agency-offer'

describe('the offer the sign-in reads from `next`', () => {
    it('is none without a next, or for any other page', () => {
        expect(agencyOfferOf(null)).toBeNull()
        expect(agencyOfferOf('')).toBeNull()
        expect(agencyOfferOf('/')).toBeNull()
        expect(agencyOfferOf('/organization')).toBeNull()
        expect(agencyOfferOf('/organization/start/done?session_id=cs_1')).toBeNull()
        expect(agencyOfferOf('/welcome?next=%2Forganization%2Fstart')).toBeNull()
    })

    it('is none, without throwing, for a next that is not a path of this site', () => {
        expect(agencyOfferOf('//')).toBeNull()
        expect(agencyOfferOf('http://[')).toBeNull()
        expect(agencyOfferOf('https://elsewhere.example/organization/start?workspaces=20')).toBeNull()
        expect(agencyOfferOf('//elsewhere.example/organization/start')).toBeNull()
    })

    it('reads the count and the trial the price card sent', () => {
        expect(agencyOfferOf('/organization/start?workspaces=20')).toEqual({ workspaces: 20, trial: true })
        expect(agencyOfferOf('/organization/start?workspaces=12&trial=0')).toEqual({ workspaces: 12, trial: false })
    })

    it('falls back on the default count when there is none or it is not a number', () => {
        expect(agencyOfferOf('/organization/start')).toEqual({ workspaces: DEFAULT_START_WORKSPACES, trial: true })
        expect(agencyOfferOf('/organization/start?workspaces=many')).toEqual({ workspaces: DEFAULT_START_WORKSPACES, trial: true })
    })

    it('keeps the count inside what an agency may buy on its own', () => {
        expect(agencyOfferOf('/organization/start?workspaces=1')?.workspaces).toBe(WHITE_LABEL_MIN_WORKSPACES)
        expect(agencyOfferOf('/organization/start?workspaces=900')?.workspaces).toBe(WHITE_LABEL_SELF_SERVE_MAX)
        expect(agencyOfferOf('/organization/start?workspaces=7.6')?.workspaces).toBe(8)
    })
})
