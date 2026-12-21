import { describe, expect, it } from 'vitest'

import { installProblems } from './template-library.js'

const t = (key: string, values: Record<string, string | number>) => `${key}:${Object.values(values).join(',')}`

describe('what an install leaves to say', () => {
    it('says the coworkers left switched off first, then those that failed, then the warnings', () => {
        expect(installProblems({ inactive: 2, failed: [{ name: 'Scout', error: 'timeout' }], warnings: ['Webhook moved'] }, t)).toEqual(['inactiveCount:2', 'notImported:Scout', 'Webhook moved'])
    })

    it('says nothing of an install that landed whole', () => {
        expect(installProblems({ inactive: 0, failed: [], warnings: [] }, t)).toEqual([])
    })
})
