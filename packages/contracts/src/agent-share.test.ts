import { describe, expect, it } from 'vitest'

import { AGENT_SHARE_MAX_COWORKERS, agentSharePlanSchema, callsLeftBehind, withPicked } from './agent-share.js'

const planCalling = (...calls: string[]) => {
    const empty = { count: 0, bytes: 0 }
    return agentSharePlanSchema.parse({ agentName: 'Scout', contents: { memories: empty, database: empty, files: empty }, warnings: [], envKeyCount: 0, mcpAuthCount: 0, calls })
}

describe('withPicked', () => {
    it('adds and takes out without touching the selection it was given', () => {
        const picked = new Set(['scout'])
        expect([...withPicked(picked, ['penny', 'atlas'], true)]).toEqual(['scout', 'penny', 'atlas'])
        expect([...withPicked(picked, ['scout'], false)]).toEqual([])
        expect([...picked]).toEqual(['scout'])
    })

    it('stops at what one link carries', () => {
        const ids = Array.from({ length: AGENT_SHARE_MAX_COWORKERS + 3 }, (_, index) => `coworker-${index}`)
        expect([...withPicked(new Set(), ids, true)]).toEqual(ids.slice(0, AGENT_SHARE_MAX_COWORKERS))
    })
})

describe('callsLeftBehind', () => {
    const [scout, penny, atlas] = ['scout', 'penny', 'atlas'].map(id => ({ id }))

    it('names who is called and stays, among the coworkers the person could add', () => {
        const plans = new Map([['scout', planCalling('penny', 'atlas', 'unknown')]])
        expect(callsLeftBehind([scout, atlas], plans, [scout, penny, atlas])).toEqual([{ from: scout, to: penny }])
    })

    it('says nothing while a plan is not read yet', () => {
        expect(callsLeftBehind([scout], new Map(), [scout, penny])).toEqual([])
    })
})
