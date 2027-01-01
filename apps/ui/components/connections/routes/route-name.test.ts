import { describe, expect, it } from 'vitest'

import { uniqueRouteName } from './RouteFields'

describe('uniqueRouteName', () => {
    it('keeps a name no other route has', () => {
        expect(uniqueRouteName('Deep work', ['Quick answers'])).toBe('Deep work')
    })

    it('numbers a name another route has, whatever its case or the spaces around it', () => {
        expect(uniqueRouteName('Deep work', [' deep WORK '])).toBe('Deep work 2')
        expect(uniqueRouteName('Deep work', ['Deep work', 'DEEP WORK 2 ', 'Deep work 4'])).toBe('Deep work 3')
    })
})
