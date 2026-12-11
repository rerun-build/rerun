// Precision bench of Smart routing: how often the decision model sends a first message to the route it
// belongs to, in several languages, with the question the hub asks (apps/ui/lib/ai/route.ts).
//
//   pnpm --filter rerun exec tsx scripts/route-bench/run.ts [--model=typesafe/jev-1.14] [--threshold=0.5] [--concurrency=8]
//
// The routes are the ready-made ones of the app, read from the English messages, six at a time as a
// workspace holds at most: a case whose route is not among them must fall back. What matters most is
// a heavy task sent to a lighter model (quality lost); a light task on the default model only saves less.
// Results go to .context/route-bench/<model>.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { routeCriterion } from '@rerun/contracts'
import { ROUTE_CASES, type RouteCase } from './corpus'

// The key of the environment, or the one of apps/ui/.env: the test key there, never a production one.
function openrouterKey(): string {
    if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY
    const envFile = resolve(import.meta.dirname, '../../.env')
    const line = existsSync(envFile) ? readFileSync(envFile, 'utf8').match(/^OPENROUTER_API_KEY=(.+)$/m)?.[1] : undefined
    const key = line?.trim().replace(/^["']|["']$/g, '')
    if (!key) throw new Error('OPENROUTER_API_KEY is neither in the environment nor in apps/ui/.env')
    return key
}

const args = new Map(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=') as [string, string | undefined]))
if (args.get('model')) process.env.RERUN_ROUTE_MODEL = args.get('model')
if (args.get('threshold')) process.env.RERUN_ROUTE_THRESHOLD = args.get('threshold')
process.env.OPENROUTER_API_KEY = openrouterKey()
const concurrency = Number(args.get('concurrency') ?? 8)
const { ROUTE_MODEL, ROUTE_THRESHOLD, routeMessage } = await import('@/lib/ai/route')

const LIGHT = new Set(['quick', 'rewrite', 'summaries', 'digests', 'inbox'])
const messages = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../packages/i18n/messages/en/connections.json'), 'utf8'))
const templates: Record<string, { name: string; description: string; example1: string; example2: string }> = messages.panel.routes.templates

// Two workspaces of six routes each, between them every ready-made route.
const WORKSPACES = [
    ['quick', 'rewrite', 'summaries', 'code', 'planning', 'clients'],
    ['digests', 'inbox', 'summaries', 'code', 'analysis', 'planning'],
]

type Row = { case: RouteCase; workspace: number; expected: string | null; got: string | null; status: string; confidence: number | null; ms: number }

async function judge(item: RouteCase, workspace: number): Promise<Row> {
    const keys = WORKSPACES[workspace]
    const routes = keys.map(key => ({ name: key, criterion: routeCriterion({ description: templates[key].description, examples: [templates[key].example1, templates[key].example2] }) }))
    const started = Date.now()
    const answer = await routeMessage({ message: item.message, routes }, 5000)
    const expected = item.route && keys.includes(item.route) ? item.route : null
    return { case: item, workspace, expected, got: answer.route, status: answer.status, confidence: answer.confidence, ms: Date.now() - started }
}

const jobs = WORKSPACES.flatMap((_, workspace) => ROUTE_CASES.map(item => () => judge(item, workspace)))
const rows: Row[] = []
for (let i = 0; i < jobs.length; i += concurrency) rows.push(...(await Promise.all(jobs.slice(i, i + concurrency).map(job => job()))))

const unavailable = rows.filter(row => row.status === 'unavailable').length
const judged = rows.filter(row => row.status !== 'unavailable')
const right = judged.filter(row => row.got === row.expected).length
const heavyToLight = judged.filter(row => row.expected && !LIGHT.has(row.expected) && row.got && LIGHT.has(row.got))
const wrongRoute = judged.filter(row => row.got && row.got !== row.expected)
const byLang = Object.fromEntries(
    [...new Set(judged.map(row => row.case.lang))].map(lang => {
        const of = judged.filter(row => row.case.lang === lang)
        return [lang, `${of.filter(row => row.got === row.expected).length}/${of.length}`]
    }),
)
const latencies = rows.map(row => row.ms).sort((a, b) => a - b)
const summary = {
    model: ROUTE_MODEL,
    threshold: ROUTE_THRESHOLD,
    cases: rows.length,
    unavailable,
    accuracy: judged.length ? right / judged.length : null,
    heavyToLight: heavyToLight.length,
    wrongRoute: wrongRoute.length,
    fallbacks: judged.filter(row => !row.got).length,
    byLang,
    p50Ms: latencies[Math.floor(latencies.length / 2)],
    p95Ms: latencies[Math.floor(latencies.length * 0.95)],
    mistakes: judged.filter(row => row.got !== row.expected).map(row => ({ message: row.case.message, expected: row.expected, got: row.got, confidence: row.confidence })),
}
const outDir = resolve(import.meta.dirname, '../../../../.context/route-bench')
mkdirSync(outDir, { recursive: true })
writeFileSync(resolve(outDir, `${ROUTE_MODEL.replace(/\W+/g, '-')}.json`), `${JSON.stringify({ summary, rows }, null, 2)}\n`)
console.log(JSON.stringify({ ...summary, mistakes: summary.mistakes.length }, null, 2))
if (heavyToLight.length > 0) process.exitCode = 1
