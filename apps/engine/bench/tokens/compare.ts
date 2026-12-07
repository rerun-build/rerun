// The table of every run in the output folder, grouped by scenario, provider and label, and with
// `--before=<label> --after=<label>` the verdict of the measurement rule of README.md.
// `--hours=24` (the default) leaves out the runs older than that: pages and models move.
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const args = new Map(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=') as [string, string]))
const OUT = resolve(process.env.TOKBENCH_OUT ?? resolve(import.meta.dirname, '../../../../.context/tokens-bench'))
const hours = Number(args.get('hours') ?? 24)
const since = Date.now() - hours * 3600_000

type Totals = { calls: number; prompt: number; read: number; write: number; uncached: number; out: number; billed: number; equivalent: number; maxPrompt: number; over100k: number }
type Run = { scenario: string; provider: string; model: string; label: string; at: string; totals: Totals; checks: { pass: boolean }[] }

const runs: Run[] = readdirSync(OUT)
    .filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(readFileSync(resolve(OUT, f), 'utf8')) as Run)
    .filter(r => r.totals && r.label && Date.parse(r.at) >= since)

// What a run costs: billed dollars on OpenRouter, the full-price equivalent on a subscription.
const costOf = (r: Run) => (r.provider === 'openrouter' ? r.totals.billed : r.totals.equivalent)
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length)

type Group = { key: string; scenario: string; provider: string; label: string; runs: Run[] }
// A provider serves several models: the model is part of what a run is compared on.
const providerOf = (run: Run) => `${run.provider}:${run.model.split('/').at(-1)}`
const groups = new Map<string, Group>()
for (const run of runs) {
    const key = `${run.scenario}/${providerOf(run)}/${run.label}`
    const group = groups.get(key) ?? { key, scenario: run.scenario, provider: providerOf(run), label: run.label, runs: [] }
    group.runs.push(run)
    groups.set(key, group)
}

function stats(group: Group) {
    const costs = group.runs.map(costOf)
    const checks = group.runs.flatMap(r => r.checks)
    return {
        n: group.runs.length,
        cost: mean(costs),
        min: Math.min(...costs),
        max: Math.max(...costs),
        uncached: Math.round(mean(group.runs.map(r => r.totals.uncached))),
        write: Math.round(mean(group.runs.map(r => r.totals.write))),
        read: Math.round(mean(group.runs.map(r => r.totals.read))),
        calls: Math.round(mean(group.runs.map(r => r.totals.calls))),
        maxPrompt: Math.max(...group.runs.map(r => r.totals.maxPrompt)),
        over100k: mean(group.runs.map(r => r.totals.over100k / Math.max(1, r.totals.calls))),
        passed: checks.filter(c => c.pass).length,
        checks: checks.length,
    }
}

const pad = (s: string | number, n: number) => String(s).padStart(n)
console.log(`${'scenario/provider:model/label'.padEnd(48)} ${pad('n', 2)} ${pad('cost $', 8)} ${pad('min', 7)} ${pad('max', 7)} ${pad('calls', 5)} ${pad('uncached', 9)} ${pad('read', 9)} ${pad('write', 8)} ${pad('maxIn', 7)} ${pad('>100K', 6)} checks`)
for (const group of [...groups.values()].sort((a, b) => a.key.localeCompare(b.key))) {
    const s = stats(group)
    console.log(`${group.key.padEnd(48)} ${pad(s.n, 2)} ${pad(s.cost.toFixed(4), 8)} ${pad(s.min.toFixed(3), 7)} ${pad(s.max.toFixed(3), 7)} ${pad(s.calls, 5)} ${pad(s.uncached, 9)} ${pad(s.read, 9)} ${pad(s.write, 8)} ${pad(s.maxPrompt, 7)} ${pad(`${Math.round(s.over100k * 100)}%`, 6)} ${s.passed}/${s.checks}`)
}

const before = args.get('before')
const after = args.get('after')
if (before && after) {
    console.log(`\n${before} → ${after}`)
    console.log('| scenario | provider | before $ (n) | after $ (n) | change | checks before → after | verdict |')
    console.log('|---|---|---|---|---|---|---|')
    const pairs = [...groups.values()].filter(g => g.label === before)
    for (const b of pairs) {
        const a = groups.get(`${b.scenario}/${b.provider}/${after}`)
        if (!a) continue
        const sb = stats(b)
        const sa = stats(a)
        const change = (sa.cost - sb.cost) / sb.cost
        const beyondNoise = sa.max < sb.min || (sa.n >= 5 && sb.n >= 5)
        const qualityHeld = sa.passed / Math.max(1, sa.checks) >= sb.passed / Math.max(1, sb.checks)
        const verdict = change <= -0.1 && beyondNoise && qualityHeld ? 'keep' : change > 0.03 ? 'loses' : 'not proven'
        console.log(`| ${b.scenario} | ${b.provider} | ${sb.cost.toFixed(4)} (${sb.n}) | ${sa.cost.toFixed(4)} (${sa.n}) | ${(change * 100).toFixed(1)} % | ${sb.passed}/${sb.checks} → ${sa.passed}/${sa.checks} | ${verdict} |`)
    }
}
