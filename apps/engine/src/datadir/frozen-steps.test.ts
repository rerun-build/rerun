import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-frozen-steps-'))

const { describe, expect, it } = await import('vitest')
const { SYSTEM_DB_MIGRATIONS } = await import('../db/systemDb.js')
const { SHARED_DB_MIGRATIONS } = await import('../db/sharedDb.js')
const { BRAIN_DB_MIGRATIONS } = await import('../db/brainDb.js')
const frozenSystemDb = await import('../db/frozen/system-db.js')
const frozenSharedDb = await import('../db/frozen/shared-db.js')
const frozenBrainDb = await import('../db/frozen/brain-db.js')

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FROZEN_DIRS = [resolve(SRC, 'datadir/steps'), resolve(SRC, 'db/frozen')]
// What a log line says is not what a step does to the data, and the logger holds nothing a step reads.
const LOGGER = resolve(SRC, 'lib/logger.ts')

type Import = { specifier: string; typeOnly: boolean }

function importsOf(file: string): Import[] {
    const source = readFileSync(file, 'utf8')
    const statements = [...source.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?'([^']+)'/gm)]
    return statements.map(([, type, specifier]) => ({ specifier, typeOnly: !!type }))
}

const resolveFrom = (file: string, specifier: string) => resolve(dirname(file), specifier.replace(/\.js$/, '.ts'))

const isFrozen = (path: string) => FROZEN_DIRS.some(dir => !relative(dir, path).startsWith('..'))

const sourceFiles = (dir: string) =>
    readdirSync(dir)
        .filter(name => name.endsWith('.ts') && !name.endsWith('.test.ts'))
        .map(name => resolve(dir, name))

function liveImports(file: string): string[] {
    return importsOf(file)
        .filter(({ specifier, typeOnly }) => {
            if (typeOnly || specifier.startsWith('node:')) return false
            if (!specifier.startsWith('.')) return specifier.startsWith('@rerun/')
            const target = resolveFrom(file, specifier)
            return !isFrozen(target) && target !== LOGGER
        })
        .map(({ specifier }) => specifier)
}

describe('a shipped migration step runs frozen code only: its module imports node, third-party packages, the logger and other frozen modules, never a live module of the engine nor @rerun/*', () => {
    const files = FROZEN_DIRS.flatMap(sourceFiles)

    it('finds the frozen modules, and would see a live import in one', () => {
        expect(files.length).toBeGreaterThanOrEqual(15)
        const file = resolve(process.env.RERUN_DATA_DIR!, 'step.ts')
        writeFileSync(file, "import { dataDir } from '../config/paths.js'\nimport type { Client } from '../db/client.js'\nimport { z } from 'zod'\nimport {\n    RERUN_MODEL,\n} from '@rerun/contracts'\n")
        expect(liveImports(file)).toEqual(['../config/paths.js', '@rerun/contracts'])
    })

    it.each(files.map(file => [relative(SRC, file), file]))('%s', (_, file) => {
        expect(liveImports(file)).toEqual([])
        expect(readFileSync(file, 'utf8')).not.toMatch(/\b(?:import|require)\s*\(/)
    })
})

describe('a ladder takes the body of every step from the frozen modules', () => {
    it('the data-dir ladder imports its runner, the io it hands to the steps, and the frozen steps, nothing else', () => {
        const file = resolve(SRC, 'datadir/migrations.ts')
        const others = importsOf(file)
            .map(({ specifier }) => specifier)
            .filter(specifier => specifier !== '../db/ladder.js' && specifier !== './step-io.js' && !isFrozen(resolveFrom(file, specifier)))
        expect(others).toEqual([])
    })

    it.each([
        ['system.db', SYSTEM_DB_MIGRATIONS, frozenSystemDb],
        ['shared.db', SHARED_DB_MIGRATIONS, frozenSharedDb],
        ['brain.db', BRAIN_DB_MIGRATIONS, frozenBrainDb],
    ] as const)('every step of %s runs a function of its frozen module', (_, steps, frozen) => {
        const bodies = new Set<unknown>(Object.values(frozen))
        expect(steps.filter(step => !bodies.has(step.up)).map(step => step.id)).toEqual([])
    })
})
