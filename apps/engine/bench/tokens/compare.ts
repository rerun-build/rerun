// The table of every run in the output folder, grouped by scenario, provider and label, and with
// `--before=<label> --after=<label>` the verdict of the measurement rule of README.md.
// `--hours=24` (the default) leaves out the runs older than that: pages and models move.
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isBilled } from './providers.js'

const args = new Map(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=') as [string, string]))
const OUT = resolve(process.env.TOKBENCH_OUT ?? resolve(import.meta.dirname, '../../../../.context/tokens-bench'))
const hours = Number(args.get('hours') ?? 24)
const since = Date.now() - hours * 3600_000

type Totals = { calls: number; prompt: number; read: number; write: number; uncached: number; out: number; billed: number; equivalent: number; maxPrompt: number; over100k: number; compactionCost?: number }
type Turn = { totals: Totals; followUpReads?: number }
type Run = { scenario: string; provider: string; model: string; label: string; at: string; totals: Totals; checks: { pass: boolean }[]; signals?: { pass: boolean }[]; control?: boolean; turns?: Turn[]; pause?: { beforeTurn: number } }

const runs: Run[] = readdirSync(OUT)
    .filter(f => f.endsWith('.json'))
    .map(f => JSON.parse(readFileSync(resolve(OUT, f), 'utf8')) as Run)
    .filter(r => r.totals && r.label && !r.control && Date.parse(r.at) >= since)

// What a run costs: what OpenRouter billed, or the full-price equivalent on a subscription.
const costOf = (r: Run) => (isBilled(r.provider) ? r.totals.billed : r.totals.equivalent)
const turnCost = (r: Run, turn: Turn | undefined) => (turn ? (isBilled(r.provider) ? turn.totals.billed : turn.totals.equivalent) : 0)
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length)

// Around a pause: the first turn after it, the turns after that one, and what ran while nobody wrote
// (a summary taken on the edge of the cache), which is the run's total less every turn's.
function pauseCosts(r: Run): { first: number; later: number; between: number } | undefined {
    if (!r.pause || !r.turns) return undefined
    const at = r.pause.beforeTurn
    const turns = r.turns.map(turn => turnCost(r, turn))
    const between = costOf(r) - turns.reduce((s, x) => s + x, 0)
    return { first: turns[at] ?? 0, later: turns.slice(at + 1).reduce((s, x) => s + x, 0), between: Math.max(0, between) }
}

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
    const signals = group.runs.flatMap(r => r.signals ?? [])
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
        signals: signals.length ? `${signals.filter(s => s.pass).length}/${signals.length}` : '-',
        compaction: mean(group.runs.map(r => r.totals.compactionCost ?? 0)),
        followUpReads: mean(group.runs.map(r => (r.turns ?? []).reduce((s, t) => s + (t.followUpReads ?? 0), 0))),
    }
}

function pauseStats(group: Group) {
    const costs = group.runs.map(pauseCosts).filter(c => c !== undefined)
    if (!costs.length) return undefined
    return { first: mean(costs.map(c => c.first)), later: mean(costs.map(c => c.later)), between: mean(costs.map(c => c.between)) }
}

const pad = (s: string | number, n: number) => String(s).padStart(n)
console.log(`${'scenario/provider:model/label'.padEnd(48)} ${pad('n', 2)} ${pad('cost $', 8)} ${pad('min', 7)} ${pad('max', 7)} ${pad('calls', 5)} ${pad('uncached', 9)} ${pad('read', 9)} ${pad('write', 8)} ${pad('maxIn', 7)} ${pad('>100K', 6)} ${pad('summ $', 7)} ${pad('reads', 5)} ${pad('checks', 7)} signals`)
for (const group of [...groups.values()].sort((a, b) => a.key.localeCompare(b.key))) {
    const s = stats(group)
    console.log(`${group.key.padEnd(48)} ${pad(s.n, 2)} ${pad(s.cost.toFixed(4), 8)} ${pad(s.min.toFixed(3), 7)} ${pad(s.max.toFixed(3), 7)} ${pad(s.calls, 5)} ${pad(s.uncached, 9)} ${pad(s.read, 9)} ${pad(s.write, 8)} ${pad(s.maxPrompt, 7)} ${pad(`${Math.round(s.over100k * 100)}%`, 6)} ${pad(s.compaction.toFixed(3), 7)} ${pad(s.followUpReads.toFixed(1), 5)} ${pad(`${s.passed}/${s.checks}`, 7)} ${s.signals}`)
    const p = pauseStats(group)
    if (p) console.log(`${''.padEnd(48)}    pause: first turn after ${p.first.toFixed(4)} $, later turns ${p.later.toFixed(4)} $, while away ${p.between.toFixed(4)} $`)
}

const before = args.get('before')
const after = args.get('after')
if (before && after) {
    console.log(`\n${before} → ${after}`)
    console.log('| scenario | provider | before $ (n) | after $ (n) | change | summaries $ | follow-up reads | checks before → after | signals before → after | verdict |')
    console.log('|---|---|---|---|---|---|---|---|---|---|')
    const pairs = [...groups.values()].filter(g => g.label === before)
    for (const b of pairs) {
        const a = groups.get(`${b.scenario}/${b.provider}/${after}`)
        if (!a) continue
        const sb = stats(b)
        const sa = stats(a)
        const change = (sa.cost - sb.cost) / sb.cost
        const beyondNoise = sa.max < sb.min || (sa.n >= 5 && sb.n >= 5)
        const qualityHeld = sa.passed / Math.max(1, sa.checks) >= sb.passed / Math.max(1, sb.checks)
        const verdict = !qualityHeld ? 'loses checks' : change <= -0.1 && beyondNoise ? 'keep' : change > 0.03 ? 'loses' : 'not proven'
        console.log(`| ${b.scenario} | ${b.provider} | ${sb.cost.toFixed(4)} (${sb.n}) | ${sa.cost.toFixed(4)} (${sa.n}) | ${(change * 100).toFixed(1)} % | ${sb.compaction.toFixed(4)} → ${sa.compaction.toFixed(4)} | ${sb.followUpReads.toFixed(1)} → ${sa.followUpReads.toFixed(1)} | ${sb.passed}/${sb.checks} → ${sa.passed}/${sa.checks} | ${sb.signals} → ${sa.signals} | ${verdict} |`)
        const pb = pauseStats(b)
        const pa = pauseStats(a)
        if (pb && pa) console.log(`|  | pause | first turn after ${pb.first.toFixed(4)} → ${pa.first.toFixed(4)}, later turns ${pb.later.toFixed(4)} → ${pa.later.toFixed(4)}, while away ${pb.between.toFixed(4)} → ${pa.between.toFixed(4)} |  |  |  |  |  |  |  |`)
    }
}
