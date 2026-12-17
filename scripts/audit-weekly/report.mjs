// The pure half of `pnpm audit:weekly`: reads what each tool printed, turns it into numbers, compares them
// with last week's report and writes the Markdown. Nothing here touches the disk or spawns a process.

import path from 'node:path'

const METRICS_MARKER = 'audit-weekly-metrics'
const REPORT_NAME = /^weekly-(\d{4}-\d{2}-\d{2})\.md$/
const DETAIL_LIMIT = 40

export const reportName = date => `weekly-${date}.md`

export function previousReportName(names, date) {
    return names
        .map(name => REPORT_NAME.exec(name))
        .filter(match => match && match[1] < date)
        .map(match => match[0])
        .sort()
        .at(-1) ?? null
}

export function parseMetrics(markdown) {
    const match = new RegExp(`<!-- ${METRICS_MARKER} (\\{.*?\\}) -->`, 's').exec(markdown ?? '')
    if (!match) return null
    try {
        return JSON.parse(match[1])
    } catch {
        return null
    }
}

export function diffMetrics(previous, current) {
    const keys = [...new Set([...Object.keys(current), ...Object.keys(previous ?? {})])].sort()
    return keys.map(key => {
        const now = typeof current[key] === 'number' ? current[key] : null
        const before = typeof previous?.[key] === 'number' ? previous[key] : null
        return { key, current: now, previous: before, change: now !== null && before !== null ? round(now - before) : null }
    })
}

const round = value => Math.round(value * 100) / 100

// `@/x` in Rerun Cloud is a file of apps/ui: an export or a file only it uses is not dead.
export function cloudUsageOf(sources) {
    const identifiers = new Set()
    const appPaths = new Set()
    for (const source of sources) {
        for (const [word] of source.matchAll(/[A-Za-z_$][\w$]*/g)) identifiers.add(word)
        for (const [, target] of source.matchAll(/['"]@\/([^'"]+)['"]/g)) appPaths.add(target.replace(/\.(tsx?|mts|mjs|js)$/, ''))
    }
    return { identifiers, appPaths }
}

const appPathOf = file => file.replace(/^apps\/ui\//, '').replace(/\.(tsx?|mts|mjs|js)$/, '').replace(/\/index$/, '')

function importedAppPaths(source, dir) {
    const targets = []
    for (const [, specifier] of source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        if (specifier.startsWith('@/')) targets.push(appPathOf(specifier.slice(2)))
        else if (specifier.startsWith('.')) targets.push(appPathOf(path.posix.join(dir, specifier)))
    }
    return targets
}

const namesIn = list =>
    list
        .split(',')
        .map(item => item.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0])
        .filter(name => /^[A-Za-z_$][\w$]*$/.test(name))

// What a file Rerun Cloud reaches takes from other files, never its own words: those would count its own
// exports as used. A name missed here shows up as dead in the report, the side a human and the typecheck
// of cloud/ catch.
function importedNames(source) {
    const names = []
    for (const [, clause] of source.matchAll(/\bimport\s+(?:type\s+)?([^'";]*?)\s+from\s*['"]/g)) {
        const named = /\{([^}]*)\}/.exec(clause)
        if (named) names.push(...namesIn(named[1]))
        const namespace = /\*\s+as\s+([A-Za-z_$][\w$]*)/.exec(clause)
        if (namespace) for (const [, member] of source.matchAll(new RegExp(`\\b${namespace[1].replace(/\$/g, '\\$')}\\.([A-Za-z_$][\\w$]*)`, 'g'))) names.push(member)
        if (/^[A-Za-z_$][\w$]*\s*(,|$)/.test(clause.trim())) names.push('default')
    }
    for (const [, list] of source.matchAll(/\{([^}]*)\}\s*=\s*await\s+import\s*\(/g)) names.push(...namesIn(list.replace(/:\s*[A-Za-z_$][\w$]*/g, '')))
    for (const [, list] of source.matchAll(/\bimport\s*\([^)]*\)\s*\.then\s*\(\s*(?:async\s*)?\(\s*\{([^}]*)\}/g)) names.push(...namesIn(list.replace(/:\s*[A-Za-z_$][\w$]*/g, '')))
    for (const [, name] of source.matchAll(/\(\s*await\s+import\s*\([^)]*\)\s*\)\s*\.([A-Za-z_$][\w$]*)/g)) names.push(name)
    return names
}

// knip runs without the entries of Rerun Cloud, so a file of apps/ui that only a file Rerun Cloud reads
// imports looks dead too: follow the imports from what Rerun Cloud reads. `readAppFile(appPath)` returns
// `{ file, source }` (`file` relative to apps/ui, with its extension) or null when apps/ui has no such file.
export function withImportClosure(cloudUsage, readAppFile) {
    const identifiers = new Set(cloudUsage.identifiers)
    const appPaths = new Set(cloudUsage.appPaths)
    const pending = [...appPaths]
    while (pending.length) {
        const found = readAppFile(pending.pop())
        if (!found) continue
        for (const name of importedNames(found.source)) identifiers.add(name)
        for (const target of importedAppPaths(found.source, path.posix.dirname(found.file))) {
            if (appPaths.has(target)) continue
            appPaths.add(target)
            pending.push(target)
        }
    }
    return { identifiers, appPaths }
}

export const fileUsedByCloud = (cloudUsage, file) => Boolean(cloudUsage) && file.startsWith('apps/ui/') && cloudUsage.appPaths.has(appPathOf(file))

export const nameUsedByCloud = (cloudUsage, name) => Boolean(cloudUsage?.identifiers.has(name))

export function summarizeKnip(json, cloudUsage = null) {
    const usedByCloud = { files: 0, exports: 0 }
    const unusedFiles = []
    const exportsByFile = []
    let exportCount = 0
    let typeCount = 0
    const dependencies = []
    const deadHere = name => {
        if (!nameUsedByCloud(cloudUsage, name)) return true
        usedByCloud.exports++
        return false
    }
    for (const row of json.issues ?? []) {
        if (row.files?.length) {
            if (fileUsedByCloud(cloudUsage, row.file)) usedByCloud.files++
            else unusedFiles.push(row.file)
        }
        const exports = (row.exports ?? []).map(issue => issue.name).filter(deadHere)
        const types = (row.types ?? []).map(issue => issue.name).filter(deadHere)
        exportCount += exports.length
        typeCount += types.length
        if (exports.length + types.length) exportsByFile.push({ file: row.file, names: [...exports, ...types] })
        for (const kind of ['dependencies', 'devDependencies']) {
            for (const issue of row[kind] ?? []) dependencies.push(`${issue.name} (${row.file})`)
        }
    }
    exportsByFile.sort((a, b) => b.names.length - a.names.length || a.file.localeCompare(b.file))
    const lines = [
        `Unused files: ${unusedFiles.length}. Unused exports: ${exportCount}. Unused types: ${typeCount}. Unused dependencies: ${dependencies.length}.`,
        ...(cloudUsage ? [`Left out because cloud/ uses them: ${usedByCloud.files} files, ${usedByCloud.exports} exports.`] : ['cloud/ is not in this checkout: what only Rerun Cloud uses shows up as unused.']),
        ...list('Unused files', unusedFiles),
        ...list('Most unused exports', exportsByFile.map(({ file, names }) => `${file} (${names.length}): ${names.slice(0, 8).join(', ')}${names.length > 8 ? ', …' : ''}`)),
        ...list('Unused dependencies', dependencies),
    ]
    return {
        metrics: { 'knip.files': unusedFiles.length, 'knip.exports': exportCount, 'knip.types': typeCount, 'knip.dependencies': dependencies.length },
        lines,
    }
}

export function summarizeJscpd(report, root = '') {
    const relative = name => (root && name.startsWith(`${root}/`) ? name.slice(root.length + 1) : name)
    const total = report.statistics?.total ?? {}
    const clones = [...(report.duplicates ?? [])].sort((a, b) => b.lines - a.lines)
    return {
        metrics: { 'jscpd.clones': total.clones ?? clones.length, 'jscpd.duplicatedLines': total.duplicatedLines ?? 0, 'jscpd.percentage': round(total.percentage ?? 0) },
        lines: [
            `${total.clones ?? clones.length} clones of 20 lines or more, ${total.duplicatedLines ?? 0} duplicated lines (${round(total.percentage ?? 0)} %) in ${total.sources ?? '?'} files.`,
            ...list('Clones', clones.map(clone => `${clone.lines} lines: ${relative(clone.firstFile.name)}:${clone.firstFile.start} and ${relative(clone.secondFile.name)}:${clone.secondFile.start}`)),
        ],
    }
}

export function summarizeEslint(resultsByPackage) {
    const byRule = new Map()
    let errors = 0
    let warnings = 0
    for (const results of Object.values(resultsByPackage)) {
        for (const result of results) {
            for (const message of result.messages ?? []) {
                const rule = message.ruleId ?? 'parse-error'
                byRule.set(rule, (byRule.get(rule) ?? 0) + 1)
                if (message.severity === 2) errors++
                else warnings++
            }
        }
    }
    const rules = [...byRule].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    return {
        metrics: { 'eslint.errors': errors, 'eslint.warnings': warnings, ...Object.fromEntries(rules.map(([rule, count]) => [`eslint.rule.${rule}`, count])) },
        lines: [
            `Linted: ${Object.keys(resultsByPackage).join(', ')}. ${errors} errors, ${warnings} warnings.`,
            ...(rules.length ? ['', '| Rule | Problems |', '|---|---|', ...rules.map(([rule, count]) => `| \`${rule}\` | ${count} |`)] : []),
        ],
    }
}

// The frozen lists of scripts/lint/repo-rules.mjs: the files still allowed to break a rule of the repository.
export function summarizeFrozen(frozenByRule) {
    const rules = Object.entries(frozenByRule).sort(([a], [b]) => a.localeCompare(b))
    return {
        metrics: Object.fromEntries(rules.map(([rule, files]) => [`lint.frozen.${rule}`, files.length])),
        lines: [
            `${rules.reduce((total, [, files]) => total + files.length, 0)} files still let through by the frozen lists.`,
            '',
            '| Rule | Frozen files |',
            '|---|---|',
            ...rules.map(([rule, files]) => `| \`${rule}\` | ${files.length} |`),
        ],
    }
}

// `pnpm outdated -r --no-table` (pnpm 8 has no JSON output): blocks of a name, `current => latest` and dependents.
export function parseOutdated(text) {
    const entries = []
    for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
        const [head, versions, dependents] = block.trim().split('\n')
        const name = /^(\S+?)(?: \((dev|optional)\))?$/.exec(head?.trim() ?? '')
        const range = /^(.*?) => (.*)$/.exec(versions?.trim() ?? '')
        if (!name || !range) continue
        entries.push({ name: name[1], kind: name[2] ?? 'prod', current: range[1].trim(), latest: range[2].trim(), dependents: dependents?.replace(/^Dependents?:\s*/, '').trim() ?? '' })
    }
    return entries
}

// A 0.x version breaks on its minor, so 0.3 to 0.4 counts as a major step.
function breakingLine(version) {
    const match = /(\d+)\.(\d+)/.exec(version)
    if (!match) return null
    return match[1] === '0' ? `0.${match[2]}` : match[1]
}

export function summarizeOutdated(entries, patched = []) {
    const behindMajor = entries.filter(entry => {
        const current = breakingLine(entry.current)
        const latest = breakingLine(entry.latest)
        return current !== null && latest !== null && current !== latest
    })
    const names = new Set(entries.map(entry => entry.name))
    const describe = entry => `${entry.name} ${entry.current} → ${entry.latest} (${entry.dependents || entry.kind})`
    return {
        metrics: { 'outdated.total': names.size, 'outdated.major': new Set(behindMajor.map(entry => entry.name)).size },
        lines: [
            `${names.size} dependencies behind their latest version, ${new Set(behindMajor.map(entry => entry.name)).size} of them by a major version.`,
            ...list('Behind by a major version', behindMajor.map(describe)),
            ...list('Patched dependencies (pinned by their patch)', patched.map(spec => {
                const name = spec.replace(/@[^@]+$/, '')
                const entry = entries.find(candidate => candidate.name === name)
                return entry ? `${spec}: latest ${entry.latest}` : `${spec}: up to date`
            })),
        ],
    }
}

function list(title, items) {
    if (!items.length) return []
    const shown = items.slice(0, DETAIL_LIMIT).map(item => `- ${item}`)
    return ['', `${title}:`, '', ...shown, ...(items.length > DETAIL_LIMIT ? [`- … and ${items.length - DETAIL_LIMIT} more`] : [])]
}

const cell = value => (value === null ? 'n/a' : String(value))
const signed = value => (value === null ? '' : value > 0 ? `+${value}` : value === 0 ? '=' : String(value))

export function renderReport({ date, previousName, sections, metrics, diff }) {
    const failed = sections.filter(section => section.error)
    return [
        `# Weekly audit, ${date}`,
        '',
        previousName ? `Compared with \`${previousName}\`.` : 'First report: nothing to compare with yet.',
        ...(failed.length ? ['', `Failed: ${failed.map(section => section.title).join(', ')} (see their section).`] : []),
        '',
        '## Numbers',
        '',
        '| Metric | This week | Previous | Change |',
        '|---|---|---|---|',
        ...diff.map(row => `| \`${row.key}\` | ${cell(row.current)} | ${cell(row.previous)} | ${signed(row.change)} |`),
        ...sections.flatMap(section => ['', `## ${section.title}`, '', ...(section.error ? [`Failed: ${section.error}`] : section.lines)]),
        '',
        `<!-- ${METRICS_MARKER} ${JSON.stringify(metrics)} -->`,
        '',
    ].join('\n')
}
