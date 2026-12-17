// @vitest-environment happy-dom
import { ANALYTICS_OFF_ATTRIBUTE } from '@rerun/contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { isAnalyticsSurface, personProperties } from './analytics'

afterEach(() => {
    document.documentElement.removeAttribute(ANALYTICS_OFF_ATTRIBUTE)
    vi.unstubAllEnvs()
})

describe('isAnalyticsSurface', () => {
    it('measures a page of the app', () => {
        expect(isAnalyticsSurface()).toBe(true)
    })

    it('measures nothing on a page the server drew for a published site', () => {
        document.documentElement.setAttribute(ANALYTICS_OFF_ATTRIBUTE, '')
        expect(isAnalyticsSurface()).toBe(false)
    })
})

describe('personProperties', () => {
    it('flags a member of the team for the internal cohort of PostHog', () => {
        vi.stubEnv('NEXT_PUBLIC_ADMIN_EMAILS', 'admin@example.com')
        expect(personProperties('admin@example.com')).toEqual({ email: 'admin@example.com', $internal_or_test_user: true })
    })

    it('never writes the flag to false, which would clear one set by hand in PostHog', () => {
        vi.stubEnv('NEXT_PUBLIC_ADMIN_EMAILS', 'admin@example.com')
        expect(personProperties('client@example.com')).toEqual({ email: 'client@example.com' })
    })
})
