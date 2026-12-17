import { describe, expect, it } from 'vitest'

import {
    cloudUsageOf,
    diffMetrics,
    parseMetrics,
    parseOutdated,
    previousReportName,
    renderReport,
    summarizeEslint,
    summarizeFrozen,
    summarizeJscpd,
    summarizeKnip,
    summarizeOutdated,
    withImportClosure,
} from './report.mjs'

describe('previousReportName', () => {
    it('takes the latest weekly report before the date, and ignores the rest of the folder', () => {
        const names = ['weekly-2026-11-30.md', 'RAPPORT.md', 'weekly-2026-12-07.md', 'weekly-2026-12-14.md', 'weekly-notes.md']
        expect(previousReportName(names, '2026-12-14')).toBe('weekly-2026-12-07.md')
    })

    it('has nothing to compare with on the first run', () => {
        expect(previousReportName(['RAPPORT.md'], '2026-12-14')).toBeNull()
        expect(previousReportName(['weekly-2026-12-14.md'], '2026-12-14')).toBeNull()
    })
})

describe('diffMetrics', () => {
    it('gives each metric its previous value and its change', () => {
        expect(diffMetrics({ 'knip.files': 5, 'jscpd.clones': 22 }, { 'knip.files': 3, 'jscpd.clones': 24 })).toEqual([
            { key: 'jscpd.clones', current: 24, previous: 22, change: 2 },
            { key: 'knip.files', current: 3, previous: 5, change: -2 },
        ])
    })

    it('keeps a metric that appeared, and one that went away or whose tool failed', () => {
        expect(diffMetrics({ 'eslint.rule.no-empty': 4 }, { 'eslint.rule.max-lines': 30 })).toEqual([
            { key: 'eslint.rule.max-lines', current: 30, previous: null, change: null },
            { key: 'eslint.rule.no-empty', current: null, previous: 4, change: null },
        ])
    })

    it('rounds the change of a percentage', () => {
        expect(diffMetrics({ 'jscpd.percentage': 0.11 }, { 'jscpd.percentage': 0.12 })[0].change).toBe(0.01)
    })

    it('lists the current metrics alone without a previous report', () => {
        expect(diffMetrics(null, { 'knip.files': 5 })).toEqual([{ key: 'knip.files', current: 5, previous: null, change: null }])
    })
})

describe('renderReport and parseMetrics', () => {
    const sections = [
        { title: 'Copies (jscpd)', lines: ['22 clones'], metrics: { 'jscpd.clones': 22 } },
        { title: 'Dependencies behind their latest version (pnpm outdated)', error: 'pnpm outdated exited with 1: ERR_PNPM_META_FETCH_FAIL', metrics: {} },
    ]
    const metrics = { 'jscpd.clones': 22 }

    it('reads back the numbers a report wrote, for next week', () => {
        const markdown = renderReport({ date: '2026-12-14', previousName: null, sections, metrics, diff: diffMetrics(null, metrics) })
        expect(parseMetrics(markdown)).toEqual(metrics)
    })

    it('shows the difference with the previous report and names the tool that failed', () => {
        const previous = { 'jscpd.clones': 20, 'outdated.total': 135 }
        const markdown = renderReport({ date: '2026-12-14', previousName: 'weekly-2026-12-07.md', sections, metrics, diff: diffMetrics(previous, metrics) })
        expect(markdown).toContain('Compared with `weekly-2026-12-07.md`.')
        expect(markdown).toContain('| `jscpd.clones` | 22 | 20 | +2 |')
        expect(markdown).toContain('| `outdated.total` | n/a | 135 |  |')
        expect(markdown).toContain('Failed: pnpm outdated exited with 1: ERR_PNPM_META_FETCH_FAIL')
    })

    it('reads nothing from a file that is not a weekly report', () => {
        expect(parseMetrics('# Audit')).toBeNull()
        expect(parseMetrics('<!-- audit-weekly-metrics {broken} -->')).toBeNull()
    })
})

describe('summarizeKnip', () => {
    const json = {
        issues: [
            { file: 'apps/ui/components/brain/BrainUnavailable.tsx', files: [{ name: 'apps/ui/components/brain/BrainUnavailable.tsx' }], exports: [], types: [] },
            { file: 'apps/ui/components/admin/AdminOnly.tsx', files: [{ name: 'apps/ui/components/admin/AdminOnly.tsx' }], exports: [], types: [] },
            { file: 'apps/ui/lib/engine/types.ts', files: [], exports: [{ name: 'engineRunSchema' }, { name: 'usedByAdmin' }], types: [{ name: 'EngineRun' }] },
            { file: 'apps/ui/package.json', dependencies: [{ name: 'left-pad' }], devDependencies: [] },
        ],
    }

    it('counts unused files, exports, types and dependencies', () => {
        expect(summarizeKnip(json).metrics).toEqual({ 'knip.files': 2, 'knip.exports': 2, 'knip.types': 1, 'knip.dependencies': 1 })
    })

    it('leaves out what Rerun Cloud imports', () => {
        const cloud = cloudUsageOf(["import { AdminOnly } from '@/components/admin/AdminOnly'\nimport { usedByAdmin } from '@/lib/engine/types'"])
        const summary = summarizeKnip(json, cloud)
        expect(summary.metrics).toEqual({ 'knip.files': 1, 'knip.exports': 1, 'knip.types': 1, 'knip.dependencies': 1 })
        expect(summary.lines).toContain('Left out because cloud/ uses them: 1 files, 1 exports.')
    })

    it('leaves out what a file Rerun Cloud reads imports in turn', () => {
        const appFiles = {
            'components/dialogs/CreateTemplateDialog': { file: 'components/dialogs/CreateTemplateDialog.tsx', source: "import { TitleStep } from './CreateTemplateTitleStep'" },
            'components/dialogs/CreateTemplateTitleStep': { file: 'components/dialogs/CreateTemplateTitleStep.tsx', source: "import { slugHint } from '@/lib/templates/slug'\nexport function TitleStep() {}" },
            'lib/templates/slug': { file: 'lib/templates/slug/index.ts', source: "export { slugHint } from '../hint'" },
        }
        const cloud = withImportClosure(cloudUsageOf(["import { CreateTemplateDialog } from '@/components/dialogs/CreateTemplateDialog'"]), appPath => appFiles[appPath] ?? null)
        const chain = {
            issues: [
                { file: 'apps/ui/components/dialogs/CreateTemplateTitleStep.tsx', files: [{ name: 'apps/ui/components/dialogs/CreateTemplateTitleStep.tsx' }], exports: [], types: [] },
                { file: 'apps/ui/lib/templates/hint.ts', files: [{ name: 'apps/ui/lib/templates/hint.ts' }], exports: [], types: [] },
                { file: 'apps/ui/lib/templates/slug/index.ts', files: [], exports: [{ name: 'slugHint' }], types: [] },
                { file: 'apps/ui/components/brain/BrainUnavailable.tsx', files: [{ name: 'apps/ui/components/brain/BrainUnavailable.tsx' }], exports: [], types: [] },
            ],
        }
        const summary = summarizeKnip(chain, cloud)
        expect(summary.metrics).toMatchObject({ 'knip.files': 1, 'knip.exports': 0 })
        expect(summary.lines).toContain('Left out because cloud/ uses them: 2 files, 1 exports.')
    })

    it('still reports an export nobody imports in a file Rerun Cloud reaches, and its namesakes', () => {
        const appFiles = { 'lib/reached': { file: 'lib/reached.ts', source: "import { kept } from '@/lib/kept'\nexport const deadHere = kept\n" } }
        const cloud = withImportClosure(cloudUsageOf(["import { kept } from '@/lib/reached'"]), appPath => appFiles[appPath] ?? null)
        const json = {
            issues: [
                { file: 'apps/ui/lib/reached.ts', files: [], exports: [{ name: 'deadHere' }], types: [] },
                { file: 'packages/contracts/src/x.ts', files: [], exports: [{ name: 'deadHere' }], types: [] },
            ],
        }
        expect(summarizeKnip(json, cloud).metrics).toMatchObject({ 'knip.exports': 2 })
    })

    it('counts what a reached file reads through a namespace or a dynamic import', () => {
        const source = [
            "import * as billing from '@/lib/billing'",
            "import Default, { type Typed, named as renamed } from '@rerun/contracts'",
            'const total = billing.priceOf(renamed)',
            "const { lazy, other: aliased } = await import('@/lib/lazy')",
            "void import('@/lib/later').then(({ later }) => later())",
            "const late = (await import('@/lib/late')).lateOne",
        ].join('\n')
        const cloud = withImportClosure(cloudUsageOf(["import '@/lib/reached'"]), appPath => (appPath === 'lib/reached' ? { file: 'lib/reached.ts', source } : null))
        for (const name of ['priceOf', 'default', 'Typed', 'named', 'lazy', 'other', 'later', 'lateOne']) expect(cloud.identifiers.has(name), name).toBe(true)
        for (const name of ['total', 'renamed', 'aliased', 'late', 'billing']) expect(cloud.identifiers.has(name), name).toBe(false)
    })
})

describe('summarizeJscpd', () => {
    it('counts the clones and names both sides from the root', () => {
        const report = {
            duplicates: [{ lines: 27, firstFile: { name: '/repo/apps/ui/a.tsx', start: 49 }, secondFile: { name: '/repo/apps/ui/b.tsx', start: 49 } }],
            statistics: { total: { clones: 1, duplicatedLines: 27, percentage: 0.1104, sources: 10 } },
        }
        const summary = summarizeJscpd(report, '/repo')
        expect(summary.metrics).toEqual({ 'jscpd.clones': 1, 'jscpd.duplicatedLines': 27, 'jscpd.percentage': 0.11 })
        expect(summary.lines).toContain('- 27 lines: apps/ui/a.tsx:49 and apps/ui/b.tsx:49')
    })
})

describe('summarizeEslint', () => {
    it('counts errors, warnings and problems per rule', () => {
        const results = [
            { messages: [{ ruleId: 'max-lines', severity: 1 }, { ruleId: 'file-size/max-lines', severity: 2 }] },
            { messages: [{ ruleId: 'max-lines', severity: 1 }, { ruleId: null, severity: 2 }] },
        ]
        expect(summarizeEslint({ 'apps/ui': results }).metrics).toEqual({
            'eslint.errors': 2,
            'eslint.warnings': 2,
            'eslint.rule.max-lines': 2,
            'eslint.rule.file-size/max-lines': 1,
            'eslint.rule.parse-error': 1,
        })
    })
})

describe('summarizeFrozen', () => {
    it('counts the files each frozen list still lets through', () => {
        const summary = summarizeFrozen({ 'rerun/no-raw-supabase-read': ['a.ts'], 'rerun/no-floating-catch': ['b.ts', 'c.ts'] })
        expect(summary.metrics).toEqual({ 'lint.frozen.rerun/no-floating-catch': 2, 'lint.frozen.rerun/no-raw-supabase-read': 1 })
        expect(summary.lines[0]).toBe('3 files still let through by the frozen lists.')
        expect(summary.lines).toContain('| `rerun/no-floating-catch` | 2 |')
    })
})

describe('parseOutdated and summarizeOutdated', () => {
    const text = [
        'ms',
        '2.0.0 => 2.1.3',
        'Dependent: pkg-a',
        '',
        'resend (dev)',
        '4.8.0 => 6.1.0',
        'Dependents: rerun, rerun-engine',
        '',
        '@streamdown/code',
        '0.3.1 => 0.4.0',
        'Dependent: rerun',
        '',
        'ai-sdk-provider-codex-cli',
        '1.3.1 => 2.4.0',
        'Dependent: rerun-engine',
    ].join('\n')

    it('reads the list printed by pnpm outdated', () => {
        expect(parseOutdated(text)[1]).toEqual({ name: 'resend', kind: 'dev', current: '4.8.0', latest: '6.1.0', dependents: 'rerun, rerun-engine' })
    })

    it('counts a 0.x minor step as a major one, and says where each patched dependency stands', () => {
        const summary = summarizeOutdated(parseOutdated(text), ['ai-sdk-provider-codex-cli@1.3.1', 'react-native-crisp-chat-sdk@0.23.1'])
        expect(summary.metrics).toEqual({ 'outdated.total': 4, 'outdated.major': 3 })
        expect(summary.lines).toContain('- ai-sdk-provider-codex-cli@1.3.1: latest 2.4.0')
        expect(summary.lines).toContain('- react-native-crisp-chat-sdk@0.23.1: up to date')
    })
})
