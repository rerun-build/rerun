import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

// A run that starts by itself for someone starts on what they may do now, asked of the hub (`wakeRights`).
// A new way to start one asks too, or says here why no one's rights are at stake.

const SRC = join(__dirname, '..')

const ASKS_NOTHING: Record<string, string> = {
    'runtime/headless-run.ts': 'defines it',
    'runtime/scheduler.ts': 'a routine works for nobody; it hands the paused runs to limit-resume.ts, which asks',
    'runtime/trigger-runner.ts': 'a webhook works for nobody',
    'runtime/held-trigger.ts': 'a webhook works for nobody',
    'checkins/run.ts': 'a check-in works for nobody, and only reads',
    'tools/builtin/call-agent.ts': 'called from a run in progress, whose person it hands on',
}

const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter(path => path.endsWith('.ts') && !path.endsWith('.test.ts') && !path.includes('__fixtures__'))
    .map(path => ({ path: relative('.', path).split(sep).join('/'), text: readFileSync(join(SRC, path), 'utf8') }))
const starters = files.filter(file => /\bstartHeadlessRun\b/.test(file.text))

describe('a run started without anyone in the chat', () => {
    it('reads what its person may do now, or is listed with the reason it has none', () => {
        const silent = starters.filter(file => !/await wakeRights\(/.test(file.text)).map(file => file.path)
        expect(silent.sort()).toEqual(Object.keys(ASKS_NOTHING).sort())
    })

    it('covers the four wakes that work for someone', () => {
        const asking = starters.filter(file => /await wakeRights\(/.test(file.text)).map(file => file.path)
        expect(asking.sort()).toEqual(['meetings/wake.ts', 'remote/job-wake.ts', 'runtime/call-end-wake.ts', 'runtime/limit-resume.ts'])
    })
})
