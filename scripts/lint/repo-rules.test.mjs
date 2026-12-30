import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Linter } from 'eslint'
import { afterEach, describe, expect, it } from 'vitest'

import { FROZEN, repoRuleConfigs } from './repo-rules.mjs'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))

function problems(file, code) {
    const linter = new Linter({ cwd: REPO_ROOT })
    const config = [{ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } }, ...repoRuleConfigs('.')]
    return linter.verify(code, config, { filename: path.join(REPO_ROOT, file) }).map(message => message.ruleId)
}

afterEach(() => {
    delete process.env.RERUN_LINT_UNFREEZE
})

describe('rerun/no-floating-catch', () => {
    const file = 'apps/engine/src/new-file.mjs'

    it.each([
        'work().catch(() => {})',
        'work().catch(() => undefined)',
        'work().catch(() => null)',
        'work().catch((error) => {})',
        'void work().catch(() => {})',
        'client?.work().catch(() => {})',
    ])('refuses a failure swallowed in the background: %s', code => {
        expect(problems(file, code)).toEqual(['rerun/no-floating-catch'])
    })

    it.each([
        'await work().catch(() => {})',
        'const result = await work().catch(() => null)',
        'work().catch(error => console.warn(error))',
        "bestEffort(work(), 'label')",
        'work().catch(() => {}).finally(done)',
    ])('lets through what is awaited, handled or reported: %s', code => {
        expect(problems(file, code)).toEqual([])
    })

    it('leaves the tests alone', () => {
        expect(problems('apps/engine/src/new-file.test.mjs', 'work().catch(() => {})')).toEqual([])
    })
})

describe('rerun/no-raw-supabase-read', () => {
    it('refuses a raw read in apps/ui and in the packages', () => {
        const read = "supabase.from('agents').select('id').eq('id', id)"
        expect(problems('apps/ui/lib/new-file.mjs', read)).toEqual(['rerun/no-raw-supabase-read'])
        expect(problems('packages/db/src/new-file.mjs', read)).toEqual(['rerun/no-raw-supabase-read'])
    })

    it('lets the returning clause of a write through', () => {
        expect(problems('apps/ui/lib/new-file.mjs', "supabase.from('agents').insert(row).select('id')")).toEqual([])
    })

    it('does not apply to the engine', () => {
        expect(problems('apps/engine/src/new-file.mjs', "db.from('agents').select('id')")).toEqual([])
    })
})

describe('rerun/no-cross-app-import and rerun/no-cloud-import', () => {
    it("refuses a path into another app's source", () => {
        expect(problems('apps/engine/src/new-file.mjs', "import { x } from '../../ui/lib/x.ts'")).toEqual(['rerun/no-cross-app-import'])
        expect(problems('packages/ui/src/new-file.mjs', "export * from '../../../apps/ui/lib/x.ts'")).toEqual(['rerun/no-cross-app-import'])
        expect(problems('apps/desktop-app/src/new-file.mjs', "await import('../../engine/src/x.ts')")).toEqual(['rerun/no-cross-app-import'])
    })

    it('lets a path inside the same app through, even to a folder named like another app', () => {
        expect(problems('apps/engine/src/tools/new-file.mjs', "import { x } from '../ui/x.ts'")).toEqual([])
        expect(problems('apps/engine/src/new-file.mjs', "import { x } from '../../../packages/contracts/src/x.ts'")).toEqual([])
    })

    it('refuses a relative path into cloud/', () => {
        expect(problems('packages/db/src/new-file.mjs', "import { x } from '../../../cloud/packages/cloud/src/x.ts'")).toEqual(['rerun/no-cloud-import'])
        expect(problems('apps/engine/src/new-file.mjs', "import { x } from './cloud/x.ts'")).toEqual([])
    })
})

describe('rerun/no-next-in-kit', () => {
    it('refuses Next and next-intl in @rerun/ui only', () => {
        expect(problems('packages/ui/src/new-file.mjs', "import Link from 'next/link'")).toEqual(['rerun/no-next-in-kit'])
        expect(problems('packages/ui/src/new-file.mjs', "import { useTranslations } from 'next-intl'")).toEqual(['rerun/no-next-in-kit'])
        expect(problems('packages/emails/src/new-file.mjs', "import Link from 'next/link'")).toEqual([])
    })
})

describe('rerun/no-queued-read', () => {
    const file = 'apps/ui/components/agent/new-panel.mjs'

    it.each([
        'listMemoriesAction(agentId)',
        'const load = async () => setRuns(await listRunsAction(agentId))',
        "useActionRead(agentId, listMemoriesAction)",
        'getAgentDetailAction(agentId).then(setDetail)',
    ])('refuses a read through a server action: %s', code => {
        expect(problems(file, code)).toEqual(['rerun/no-queued-read'])
        expect(problems('apps/ui/hooks/useNewThing.mjs', code)).toEqual(['rerun/no-queued-read'])
        expect(problems('apps/ui/stores/new-thing.store.mjs', code)).toEqual(['rerun/no-queued-read'])
    })

    it.each([
        "useActionRead(agentId, () => readBootPartFor('agentMemories', agentId))",
        "readFromHub('agentFiles', agentId, path, true)",
        'await createMemoryAction(agentId, { content })',
        'await deleteMemoryAction(agentId, id)',
    ])('lets a read out of the queue and a write through: %s', code => {
        expect(problems(file, code)).toEqual([])
    })

    it('leaves the server and the tests alone', () => {
        expect(problems('apps/ui/app/api/bootstrap/new-file.mjs', 'listMemoriesAction(agentId)')).toEqual([])
        expect(problems('apps/ui/components/agent/new-panel.test.mjs', 'listMemoriesAction(agentId)')).toEqual([])
    })
})

describe('rerun/no-leading-quantifier-regex', () => {
    const file = 'packages/contracts/src/new-file.mjs'

    it.each([
        'const block = /\\n*\\[Files: ([^\\]\\n]+)\\]\\s*$/',
        'const mark = /\\s*(?:…|\\.{3}|:)$/',
        "const label = /([\\w.\\- ]+?) requires credits/i",
        "text.replace(/\\s+$/, '')",
        "text.replace(/[ \\t]*\\|[ \\t]*/g, ' ')",
        'const either = /^a|\\s+b/',
        'const optional = /-?\\s*x/',
        'const lineStart = /^\\s*x/m',
        'const lineEnd = /$\\n+x/m',
    ])('refuses a pattern that opens on an unbounded quantifier: %s', code => {
        expect(problems(file, code)).toEqual(['rerun/no-leading-quantifier-regex'])
    })

    it.each([
        "text.replace(/\\s+/g, ' ')",
        'const words = /\\S+\\s*/g',
        'const anchored = /^\\s*-\\s*$/',
        'const sticky = /\\s*:/y',
        'const literal = / requires credits/gi',
        'const bounded = /\\s{0,3}#/',
        'const version = /\\d+([.-]\\d+)*/g',
        'const word = /\\b\\s+x/',
        'const behind = /(?<![\\w-])([\\w-]+)="([^"]*)"/g',
        'const heading = /^#{4,}\\s+/gm',
        'const indented = /^[ \\t]*x/gm',
    ])('lets through a pattern that cannot run back over its text: %s', code => {
        expect(problems(file, code)).toEqual([])
    })

    it('leaves the tests alone', () => {
        expect(problems('packages/contracts/src/new-file.test.mjs', 'const block = /\\n*\\[x\\]$/')).toEqual([])
    })
})

describe('rerun/no-super-linear-regex', () => {
    it.each([
        String.raw`const url = /url\s*\(\s*(['"]?)([^'")]*)\1\s*\)/gi`,
        String.raw`const name = /^\s*"?([^"<]*?)"?\s*</`,
        String.raw`const value = /--([\w-]+)\s*:\s*([^;]+);/g`,
    ])('refuses quantifiers that trade the same characters: %s', code => {
        expect(new Set(problems('apps/ui/lib/new-file.mjs', code))).toEqual(new Set(['rerun/no-super-linear-regex']))
        expect(new Set(problems('apps/engine/src/new-file.mjs', code))).toEqual(new Set(['rerun/no-super-linear-regex']))
    })

    it.each([String.raw`const url = /url\s*\(([^)]*)\)/gi`, String.raw`const value = /--([\w-]+)\s*:([^;]+);/g`])('lets a linear regex through: %s', code => {
        expect(problems('packages/contracts/src/new-file.mjs', code)).toEqual([])
    })
})

describe('the frozen lists', () => {
    it('let a frozen file through until RERUN_LINT_UNFREEZE=1', () => {
        const [file] = FROZEN['rerun/no-cross-app-import']
        const code = "import { x } from '../../engine/src/x.ts'"
        expect(problems(file, code)).toEqual([])
        process.env.RERUN_LINT_UNFREEZE = '1'
        expect(problems(file, code)).toEqual(['rerun/no-cross-app-import'])
    })

    it('only name files that exist', () => {
        const missing = Object.values(FROZEN).flat().filter(file => !existsSync(path.join(REPO_ROOT, file)))
        expect(missing).toEqual([])
    })
})

describe('repoRuleConfigs', () => {
    it("writes apps/ui's globs and frozen files relative to apps/ui", () => {
        const configs = repoRuleConfigs('apps/ui')
        expect(configs.map(config => config.name)).not.toContain('rerun/no-next-in-kit')
        const supabase = configs.find(config => config.name === 'rerun/no-raw-supabase-read')
        expect(supabase.files).toEqual(['**/*.{js,mjs,cjs,ts,tsx,mts}'])
        expect(supabase.ignores).toContain('scripts/verify-templates.mts')
        const lucide = configs.find(config => config.name === 'rerun/no-lucide-import')
        expect(lucide.ignores).toContain('cloud-oss/icons.ts')
    })
})
