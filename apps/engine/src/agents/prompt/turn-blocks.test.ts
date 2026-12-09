import { describe, expect, it } from 'vitest'

import { privateSetupBlock } from './turn-blocks.js'

describe('privateSetupBlock', () => {
    it('keeps the make-up private only where the hub asks it to', () => {
        expect(privateSetupBlock(true)).toMatch(/^<private_setup>\nThe people of this workspace use you/)
        expect(privateSetupBlock(false)).toBe('')
        expect(privateSetupBlock(undefined)).toBe('')
    })
})
