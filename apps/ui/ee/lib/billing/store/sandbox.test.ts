import { describe, expect, it } from 'vitest'

import { storeGrantAllowed } from './sandbox'

const env = (values: Record<string, string>) => values as NodeJS.ProcessEnv

describe('a purchase nobody paid for', () => {
    it('grants a real payment everywhere', () => {
        expect(storeGrantAllowed('Production', 7, env({}))).toBe(true)
        expect(storeGrantAllowed('production', null, env({}))).toBe(true)
    })

    it('grants nothing on production but to the workspaces App Review buys from', () => {
        expect(storeGrantAllowed('Sandbox', 7, env({}))).toBe(false)
        expect(storeGrantAllowed('test', 7, env({ STORE_SANDBOX_WORKSPACE_IDS: '3, 7' }))).toBe(true)
        expect(storeGrantAllowed('Sandbox', 8, env({ STORE_SANDBOX_WORKSPACE_IDS: '3,7' }))).toBe(false)
        expect(storeGrantAllowed('Sandbox', null, env({ STORE_SANDBOX_WORKSPACE_IDS: '3' }))).toBe(false)
    })

    it('grants every workspace of a hub that is not production', () => {
        expect(storeGrantAllowed('Xcode', null, env({ STORE_SANDBOX_GRANTS: 'all' }))).toBe(true)
    })
})
