import { describe, expect, it } from 'vitest'
import { OPENCODE_SNAPSHOT } from '@rerun/contracts'
import { discoveredModelName, modelName } from './ai-sources'
import { pickedModelLabel, toGroup } from './model-groups'
import { modelLogLabel } from './models'
import type { BoxConnection } from './types'
import { englishTranslator } from '@/lib/i18n/english-translator'

const t = englishTranslator('connections')

const FLASH = 'go/deepseek-v4.1-flash'
const SNAPSHOT_NAME = OPENCODE_SNAPSHOT.find(model => model.id === FLASH)!.label
const LIVE_NAME = `${SNAPSHOT_NAME}, renamed upstream`

function opencode(providerModels: BoxConnection['providerModels'] = [{ id: FLASH, label: LIVE_NAME, plan: 'go', contextWindow: 1000000, images: true, price: { input: 0.15, output: 0.6, cacheRead: 0.003 } }]): BoxConnection {
    return {
        id: 'cnx-opencode',
        name: 'OpenCode',
        provider: 'opencode',
        models: [FLASH],
        extraModels: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        connected: true,
        credentialRejected: false,
        planLimits: null,
        cliModels: null,
        providerModels,
        discoveredModels: null,
        customHeaders: [],
    }
}

// OpenCode renames a model without changing its id (RER-1480): the box reads the name of the day,
// the build carries the one of the day its snapshot was cut.
describe("an OpenCode model renamed since the build's snapshot", () => {
    it("goes by the box's name in the picker, its button included", () => {
        const group = toGroup(opencode(), t)
        expect(group.models.find(model => model.id === FLASH)?.label).toBe(LIVE_NAME)
        expect(pickedModelLabel([group], 'cnx-opencode', FLASH)).toBe(LIVE_NAME)
    })

    it('goes by that name wherever a pair is named', () => {
        expect(modelName('cnx-opencode', FLASH, undefined, [opencode()])).toBe(LIVE_NAME)
    })

    it('goes by that name where no connection is recorded (logs, usage)', () => {
        expect(discoveredModelName([opencode()], null, FLASH)).toBe(LIVE_NAME)
    })

    it('keeps its provider in the logs', () => {
        expect(modelLogLabel(FLASH, undefined, discoveredModelName([opencode()], null, FLASH))).toBe(`OpenCode ${LIVE_NAME}`)
    })

    it('keeps the snapshot name on a box that reads no catalog', () => {
        expect(toGroup(opencode(null), t).models.find(model => model.id === FLASH)?.label).toBe(SNAPSHOT_NAME)
        expect(modelName('cnx-opencode', FLASH, undefined, [opencode(null)])).toBe(SNAPSHOT_NAME)
    })

    it('is not renamed on another connection', () => {
        expect(modelName('cnx-other', FLASH, undefined, [opencode()])).toBe(SNAPSHOT_NAME)
    })
})
