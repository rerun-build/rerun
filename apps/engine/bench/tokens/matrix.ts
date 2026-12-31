// The runs a step of the stack is measured on: each case (scenario:provider[:model]) `--runs` times on
// each tree, the branch below and the branch of the change, interleaved so both sides meet the same
// hour of the providers, `--parallel` at a time. Prints the verdict of compare.ts and what OpenRouter
// billed for the whole matrix.
//
//   npx tsx bench/tokens/matrix.ts --cases=long:openrouter,long:claude --runs=3 \
//     --trees=before:/path/to/branch-below/apps/engine,after:.
//
// Without `--trees`, the matrix runs on this checkout under `--label`.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { isBilled } from './providers.js'

const args = new Map(process.argv.slice(2).map(a => a.replace(/^--/, '').split(/=(.*)/s).slice(0, 2) as [string, string]))
const runs = Number(args.get('runs') ?? 3)
const parallel = Math.max(1, Number(args.get('parallel') ?? 3))
const cases = (args.get('cases') ?? '').split(',').filter(Boolean)
if (!cases.length) throw new Error('--cases=<scenario>:<provider>[:<model>],… is required')
const trees = (args.get('trees') ?? `${args.get('label') ?? 'base'}:.`).split(',').map(tree => {
    const [label, dir] = tree.split(/:(.*)/s)
    return { label: label!, dir: resolve(dir || '.') }
})
const OUT = resolve(process.env.TOKBENCH_OUT ?? resolve(import.meta.dirname, '../../../../.context/tokens-bench'))
// The CLI the engine starts reads every setting it finds, a CLAUDE.md included (README.md).
const claudeConfigDir = process.env.CLAUDE_CONFIG_DIR ?? mkdtempSync(resolve(tmpdir(), 'tokens-bench-claude-'))

function scriptOf(scenario: string): string {
    if (scenario.startsWith('cos-')) return 'bench/tokens/foreman.ts'
    if (scenario.startsWith('routine')) return 'bench/tokens/routine.ts'
    if (['routing', 'floor', 'skill-choice'].includes(scenario)) return `bench/tokens/${scenario}.ts`
    return 'bench/tokens/session.ts'
}

type Job = { label: string; dir: string; scenario: string; provider: string; model?: string; run: number }
// Run 1 of every case and tree first, then run 2…: a provider having a slow hour weighs on both sides.
const jobs: Job[] = []
for (let run = 1; run <= runs; run++)
    for (const spec of cases)
        for (const tree of trees) {
            const [scenario, provider, model] = spec.split(':')
            jobs.push({ ...tree, scenario: scenario!, provider: provider ?? 'openrouter', model, run })
        }

type Done = { job: Job; file?: string; code: number | null }

function runJob(job: Job): Promise<Done> {
    const name = `${job.scenario}/${job.provider}${job.model ? `:${job.model}` : ''}/${job.label} #${job.run}`
    console.log(`start ${name}`)
    return new Promise(done => {
        const child = spawn('npx', ['tsx', scriptOf(job.scenario)], {
            cwd: job.dir,
            env: { ...process.env, SCENARIO: job.scenario, PROVIDER: job.provider, ...(job.model ? { MODEL: job.model } : {}), LABEL: job.label, TOKBENCH_OUT: OUT, CLAUDE_CONFIG_DIR: claudeConfigDir },
            stdio: ['ignore', 'pipe', 'pipe'],
        })
        let file: string | undefined
        let tail = ''
        const onLine = (chunk: Buffer) => {
            for (const line of chunk.toString().split('\n')) {
                if (line.endsWith('.json') && line.startsWith('/')) file = line.trim()
                if (/TOTAL|FAILED|Error/.test(line)) console.log(`  ${name}: ${line.trim()}`)
                if (line.trim()) tail = line.trim()
            }
        }
        child.stdout.on('data', onLine)
        child.stderr.on('data', onLine)
        child.on('close', code => {
            if (code !== 0) console.log(`  ${name}: exited ${code}, last line: ${tail}`)
            done({ job, file, code })
        })
    })
}

const results: Done[] = []
const queue = [...jobs]
await Promise.all(
    Array.from({ length: Math.min(parallel, jobs.length) }, async () => {
        for (let job = queue.shift(); job; job = queue.shift()) results.push(await runJob(job))
    }),
)

const billed = results.flatMap(r => (r.file ? [(JSON.parse(readFileSync(r.file, 'utf8')) as { provider: string; totals: { billed: number } })] : [])).filter(r => isBilled(r.provider)).reduce((s, r) => s + r.totals.billed, 0)
const failed = results.filter(r => r.code !== 0 || !r.file)
console.log(`\n${results.length - failed.length}/${results.length} runs done, OpenRouter billed ${billed.toFixed(4)} $`)
for (const r of failed) console.log(`  failed: ${r.job.scenario}/${r.job.provider}/${r.job.label} #${r.job.run}`)

if (trees.length === 2) {
    const compare = spawn('npx', ['tsx', resolve(import.meta.dirname, 'compare.ts'), `--before=${trees[0]!.label}`, `--after=${trees[1]!.label}`], { stdio: 'inherit', env: { ...process.env, TOKBENCH_OUT: OUT } })
    await new Promise(r => compare.on('close', r))
}
