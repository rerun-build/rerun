import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '..')
const HELPER = join(SRC, 'lib/frontmatter.ts')
// Data-dir migration steps are frozen (frozen-steps.test.ts): they may not import a live module nor be
// edited, so they keep their own `matter(...)`. `closeScriptedEngines`, run by the ladder before any
// step, takes `eval` away from them (`vault/adopt.test.ts` plays a `---js` skill through step 6).
const FROZEN_STEPS = join(SRC, 'datadir/steps')

// A direct call to gray-matter's `matter(...)` runs the front matter through a language engine, which
// is the RER-1783 hole. The lookbehind keeps the standalone `matter(` and skips `parseFrontmatter(`
// (the helper), `matter.stringify(` and `matter.test(` (no `(` right after `matter`).
const PARSE_CALL = /(?<![\w$])matter\s*\(/

function sources(dir: string, out: string[] = []): string[] {
    if (dir === FROZEN_STEPS) return out
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name)
        if (entry.isDirectory()) sources(path, out)
        else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) out.push(path)
    }
    return out
}

describe('front matter has a single parser (RER-1783)', () => {
    it('no file but lib/frontmatter.ts calls matter(...) to parse', () => {
        const offenders = sources(SRC)
            .filter(path => path !== HELPER)
            .filter(path => PARSE_CALL.test(readFileSync(path, 'utf8')))
            .map(path => relative(SRC, path))
        expect(offenders).toEqual([])
    })
})
