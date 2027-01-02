import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { removeOtherVersions } from './tool-versions.js'

describe('removeOtherVersions', () => {
    it('keeps the installed version only, half-done installs removed too', async () => {
        const root = mkdtempSync(resolve(tmpdir(), 'rerun-tool-versions-'))
        for (const dir of ['0.1.0', '0.1.0.staging-12', '0.2.0']) mkdirSync(resolve(root, dir, 'node_modules'), { recursive: true })
        await removeOtherVersions(resolve(root, '0.2.0'))
        expect(readdirSync(root)).toEqual(['0.2.0'])
        expect(readdirSync(resolve(root, '0.2.0'))).toEqual(['node_modules'])
    })

    it('does nothing when no version was ever installed', async () => {
        const root = mkdtempSync(resolve(tmpdir(), 'rerun-tool-versions-'))
        await expect(removeOtherVersions(resolve(root, 'missing', '0.2.0'))).resolves.toBeUndefined()
    })
})
