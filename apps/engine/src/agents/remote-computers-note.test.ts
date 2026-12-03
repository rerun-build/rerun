import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-computers-note-'))
process.env.RERUN_REMOTE_COMPUTERS = 'on'

const brand = vi.hoisted(() => ({ whiteLabel: false }))
vi.mock('../brand/brand.js', () => ({ boxBrand: () => ({ name: brand.whiteLabel ? 'Nordlys' : 'Rerun', whiteLabel: brand.whiteLabel, supportEmail: null }) }))

const { describe, expect, it } = await import('vitest')
const { noComputerLinked } = await import('./remote-computers-note.js')

describe('the offer to link a computer', () => {
    it('is made while none is linked, under the Rerun brand only', async () => {
        brand.whiteLabel = false
        expect(await noComputerLinked(true)).toBe(true)
        expect(await noComputerLinked(false)).toBe(false)
        brand.whiteLabel = true
        expect(await noComputerLinked(true)).toBe(false)
    })
})
