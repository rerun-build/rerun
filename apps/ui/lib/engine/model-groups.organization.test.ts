import { describe, expect, it } from 'vitest'
import { RERUN_MODELS } from '@rerun/contracts'
import { isUsable, offeredModels, rerunCreditOf } from './ai-sources'
import { pickedModelLabel, toGroup } from './model-groups'
import type { BoxConnection } from './types'
import { englishTranslator } from '@/lib/i18n/english-translator'

const t = englishTranslator('connections')

function rerun(organizationCatalog?: BoxConnection['organizationCatalog'], extraModels: string[] = []): BoxConnection {
    return {
        id: 'rerun',
        name: 'Rerun',
        provider: 'rerun',
        models: [RERUN_MODELS.balanced, RERUN_MODELS.fast, RERUN_MODELS.smart],
        extraModels,
        createdAt: '2026-01-01T00:00:00.000Z',
        connected: true,
        credentialRejected: false,
        planLimits: null,
        cliModels: null,
        providerModels: null,
        discoveredModels: null,
        customHeaders: [],
        organizationCatalog,
    }
}

const CATALOG = [
    { id: 'kimi', label: 'Kimi for long files', description: 'Reads whole contracts' },
    { id: RERUN_MODELS.fast, label: null, description: null },
    { id: RERUN_MODELS.smart, label: 'Deep', description: null },
]

describe("the Rerun picker of an organization's workspace", () => {
    it('lists the allowed models its box runs, in the order and under the names the organization gave them', () => {
        const group = toGroup(rerun(CATALOG, ['kimi']), t)

        expect(group.models.map(model => [model.id, model.label])).toEqual([
            ['kimi', 'Kimi for long files'],
            [RERUN_MODELS.fast, 'Fast'],
            [RERUN_MODELS.smart, 'Deep'],
        ])
        expect(group.models[0]?.description).toBe('Reads whole contracts')
    })

    // An engine that predates the catalogue runs the tiers alone: its picker never offers what it cannot run.
    it('leaves out what an older box does not run, and what the workspace is not allowed', () => {
        const ids = offeredModels(rerun(CATALOG)).map(model => model.id)

        expect(ids).toEqual([RERUN_MODELS.fast, RERUN_MODELS.smart])
        expect(ids).not.toContain(RERUN_MODELS.balanced)
    })

    it('names the picked model as its row does', () => {
        expect(pickedModelLabel([toGroup(rerun(CATALOG, ['kimi']), t)], 'rerun', 'kimi')).toBe('Kimi for long files')
    })

    it('changes nothing for a workspace no organization runs', () => {
        expect(offeredModels(rerun()).map(model => model.id)).toEqual([RERUN_MODELS.balanced])
    })

    // The credit pays for Fast and a key for the other: a spent credit holds back Fast alone.
    it('says which models a key pays for, so a spent credit leaves them usable', () => {
        const mixed = rerun([{ id: 'kimi', label: 'Kimi', description: null, onKey: true }, CATALOG[1]], ['kimi'])
        const spent = rerunCreditOf({ plan: 'managed', organization_id: 'org', rerun_budget_micros: 1, rerun_used_micros: 1, rerun_topup_micros: 0, current_period_end: null, rerun_credit_paused_at: null })

        expect(toGroup(mixed, t).models.map(model => [model.id, !!model.onKey])).toEqual([
            ['kimi', true],
            [RERUN_MODELS.fast, false],
        ])
        expect(isUsable(mixed, spent)).toBe(true)
    })
})
