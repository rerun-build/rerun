import type { AgentModels, PlanWindowView } from '@rerun/contracts'

import { modelChip, runningModel } from './models'

jest.mock('@/api/client', () => ({ hub: jest.fn() }))

const RERUN = { connectionId: 'rerun', label: 'Rerun', provider: 'rerun' as const, models: [{ id: 'rerun-max', label: 'Rerun Max' }], defaultModel: 'rerun-max' }
const OLLAMA = { connectionId: 'ollama', label: 'Ollama', provider: 'custom' as const, models: [{ id: 'llama-4-70b', label: 'llama-4-70b' }], defaultModel: '' }

const modelsOf = (overrides: Partial<AgentModels>): AgentModels => ({ groups: [RERUN, OLLAMA], pinned: null, resolved: null, boxDefault: { connectionId: 'rerun', model: 'rerun-max' }, ...overrides }) as AgentModels

describe('the model a coworker runs', () => {
    it('follows the workspace default and says so', () => {
        expect(modelChip(modelsOf({}), label => `Default · ${label}`)).toEqual({ id: 'rerun-max', label: 'Default · Rerun Max', provider: 'rerun' })
    })

    it('says Smart routing only while a route can be picked', () => {
        const pinned = { connectionId: 'rerun', model: 'rerun-max' }
        const routed = (available: boolean) => modelChip(modelsOf({ pinned, resolved: pinned, smartRouting: { on: true, available } }), label => `Default · ${label}`, 'Smart routing')
        expect(routed(true)?.label).toBe('Smart routing')
        expect(routed(false)?.label).toBe('Rerun Max')
    })

    it('names a pinned custom endpoint under the server mark', () => {
        const pinned = { connectionId: 'ollama', model: 'llama-4-70b' }
        expect(modelChip(modelsOf({ pinned, resolved: pinned }), label => `Default · ${label}`)).toEqual({ id: 'llama-4-70b', label: 'llama-4-70b', provider: 'custom' })
    })

    // An older build is not sent the group of a provider it does not know: the model still shows.
    it('still names a model whose connection is not in the list', () => {
        const pinned = { connectionId: 'gone', model: 'qwen-3' }
        expect(runningModel(modelsOf({ pinned, resolved: pinned }))).toEqual({ id: 'qwen-3', label: 'qwen-3', provider: 'custom' })
    })

    it('names nothing before the hub says what runs', () => {
        expect(runningModel(null)).toBeUndefined()
        expect(runningModel(modelsOf({ boxDefault: null }))).toBeUndefined()
    })
})

describe('the usage the chip rings, as on the web', () => {
    const session = { name: 'Session', usedPercent: 42, reset: 'resets in 2h', kind: 'session' as const }
    const weekly = { name: 'Weekly', usedPercent: 68, reset: null, kind: 'weekly' as const }
    const opus = { name: 'Opus weekly', usedPercent: 88, reset: null, kind: 'model' as const }
    const usageOf = (connectionId: string, planWindows?: PlanWindowView[]) => {
        const group = { connectionId, label: 'Plan', provider: 'claude' as const, models: [{ id: 'opus', label: 'Opus' }], defaultModel: 'opus', planWindows }
        const pinned = { connectionId, model: 'opus' }
        return runningModel(modelsOf({ groups: [group], pinned, resolved: pinned }))?.usage ?? null
    }
    const claude = (planWindows: PlanWindowView[]) => usageOf('cnx-claude', planWindows)

    it('rings the session inside and the fullest longer window outside', () => {
        expect(claude([session, weekly])).toEqual({ inner: 42, outer: 68, windows: [session, weekly] })
        expect(claude([session, weekly, opus])?.outer).toBe(88)
    })

    it('fills one ring when the plan has a single window, or when the hub does not name the kinds', () => {
        expect(claude([session])).toEqual({ inner: 42, outer: null, windows: [session] })
        expect(claude([weekly, opus])).toEqual({ inner: 88, outer: null, windows: [opus] })
        const unnamed = [{ ...session, kind: undefined }, { ...weekly, kind: undefined }]
        expect(claude(unnamed)).toEqual({ inner: 68, outer: null, windows: [unnamed[1]] })
    })

    it('rings the Rerun credit alone', () => {
        const credit = { name: 'Monthly credit', usedPercent: 23, reset: 'resets Dec 19' }
        expect(usageOf('rerun', [credit])).toEqual({ inner: 23, outer: null, windows: [credit] })
    })

    it('rings nothing before the plan has been read', () => {
        expect(claude([])).toBeNull()
        expect(usageOf('rerun')).toBeNull()
        expect(runningModel(modelsOf({}))).not.toHaveProperty('usage')
    })
})
