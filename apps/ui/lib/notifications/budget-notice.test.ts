import { describe, expect, it } from 'vitest'
import { decideBudgetNotice } from './budget-notice'

describe('decideBudgetNotice', () => {
    it('inserts and emails a normal workspace on the first notice', () => {
        expect(decideBudgetNotice({ recentNoticeExists: false })).toEqual({ insert: true, email: true })
    })

    it('does nothing while a recent notice exists', () => {
        expect(decideBudgetNotice({ recentNoticeExists: true })).toEqual({ insert: false, email: false })
    })
})
