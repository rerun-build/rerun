import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const APPS = __dirname
const REEXPANSION = /\\u000[0-3]\(\\d\+\)\\u000[0-3]/

function tsFiles(dir: string): string[] {
    const out: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) out.push(...tsFiles(path))
        else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) out.push(path)
    }
    return out
}

describe('markdown converters that use hold sentinels', () => {
    it('strip the control sentinels from their input', () => {
        const offenders = tsFiles(APPS).filter(path => {
            const source = readFileSync(path, 'utf8')
            return REEXPANSION.test(source) && !source.includes('stripControlSentinels')
        })
        expect(offenders).toEqual([])
    })
})
