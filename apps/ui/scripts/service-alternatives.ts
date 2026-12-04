import { writeFileSync } from 'node:fs'
import { ALTERNATIVE_THRESHOLD } from '../lib/services/alternatives'
import { rateNewServices, rateServices, type ServiceReport } from '../lib/services/alternatives-rating'

// Maps catalogue services to their alternatives (connectors that do the same job) in
// `service_alternatives`. The rating itself is in lib/services/alternatives-rating.ts.
//
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/service-alternatives.ts add <out.json> <slug...> [--write]
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/service-alternatives.ts run <out.json> [slug...] [--write]
//
// `add` rates services just added to the catalogue both ways, at a cost linear in the catalogue: the
// add-service skill does the same through POST /api/admin/services/alternatives of the admin.
// `run` rates the given services, or the whole catalogue, against everything: it costs the square of
// the catalogue, for a change of the question or the model.
// Without `--write` nothing is stored, the run only prints and dumps the report. Pairs an admin set
// by hand are never touched. Add `--env-file=.env.profile.staging` after `.env` to target staging.

function formatReport(report: ServiceReport) {
    return `${report.slug}: ${report.alternatives.map(candidate => `${candidate.slug} ${candidate.sameJob.toFixed(2)}`).join(', ') || '(none)'}`
}

async function run(outPath: string, slugs: string[], write: boolean) {
    const reports = await rateServices(slugs, { write, onReport: report => console.log(formatReport(report)) })
    writeFileSync(outPath, JSON.stringify(reports, null, 2))
    const cost = reports.reduce((sum, report) => sum + report.cost, 0)
    console.log(`\n${reports.length} services, $${cost.toFixed(4)}, report in ${outPath}${write ? ', written to service_alternatives' : ' (dry run)'}`)
}

async function add(outPath: string, slugs: string[], write: boolean) {
    const rating = await rateNewServices(slugs, { write })
    for (const report of rating.outgoing) console.log(formatReport(report))
    for (const slug of slugs) {
        const alternativeOf = rating.incoming.filter(pair => pair.alternativeSlug === slug && pair.sameJob >= ALTERNATIVE_THRESHOLD).sort((a, b) => b.sameJob - a.sameJob)
        console.log(`${slug} replaces: ${alternativeOf.map(pair => `${pair.serviceSlug} ${pair.sameJob.toFixed(2)}`).join(', ') || '(none)'}`)
    }
    writeFileSync(outPath, JSON.stringify(rating, null, 2))
    console.log(`\n${slugs.length} added services, $${rating.cost.toFixed(4)}, report in ${outPath}${write ? ', written to service_alternatives' : ' (dry run)'}`)
}

async function main() {
    const [command, outPath, ...rest] = process.argv.slice(2)
    const slugs = rest.filter(arg => !arg.startsWith('--'))
    const write = rest.includes('--write')
    if (command === 'run' && outPath) return run(outPath, slugs, write)
    if (command === 'add' && outPath && slugs.length) return add(outPath, slugs, write)
    console.log('Usage: service-alternatives.ts add <out.json> <slug...> [--write] | run <out.json> [slug...] [--write]')
    process.exit(1)
}

main().catch(error => {
    console.error(error)
    process.exit(1)
})
