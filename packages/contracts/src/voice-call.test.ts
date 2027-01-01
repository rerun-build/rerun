import { describe, expect, it } from 'vitest'

import { callNames } from './voice-call.js'

describe('the names a call should expect', () => {
    it('is the product, then the apps, each once', () => {
        expect(callNames('Rerun', ['Linear', ' Folk ', 'Linear', ' '])).toEqual(['Rerun', 'Linear', 'Folk'])
    })

    it('stays a short list', () => {
        const apps = Array.from({ length: 200 }, (_, i) => `App ${i}`)
        expect(callNames('Rerun', apps)).toHaveLength(50)
    })
})
