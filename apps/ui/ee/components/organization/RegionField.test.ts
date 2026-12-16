import type { WorkspaceRegion } from '@rerun/cloud/engines'
import { describe, expect, it } from 'vitest'

import { closestRegion } from './RegionField'

const region = (id: string, continent: WorkspaceRegion['continent'], available = true): WorkspaceRegion => ({ id, country: id.toUpperCase(), city: 'City', timeZone: 'UTC', continent, available })
const REGIONS = [region('de', 'europe'), region('fi', 'europe'), region('ca', 'northAmerica'), region('us', 'northAmerica')]

describe('closestRegion', () => {
    it('picks the first free region of the continent the browser is on', () => {
        expect(closestRegion(REGIONS, 'Europe/Paris')).toBe('de')
        expect(closestRegion(REGIONS, 'America/Chicago')).toBe('ca')
        expect(closestRegion([region('ca', 'northAmerica', false), ...REGIONS.slice(3)], 'America/Chicago')).toBe('us')
    })

    it('falls back on the first free region anywhere, and on none when all are full', () => {
        expect(closestRegion(REGIONS, 'Asia/Tokyo')).toBe('de')
        expect(closestRegion(REGIONS, null)).toBe('de')
        expect(closestRegion([region('de', 'europe', false), region('ca', 'northAmerica')], 'Europe/Paris')).toBe('ca')
        expect(closestRegion(REGIONS.map(each => ({ ...each, available: false })), 'Europe/Paris')).toBeNull()
        expect(closestRegion([], 'Europe/Paris')).toBeNull()
    })
})
