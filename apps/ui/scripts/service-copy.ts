import { translateServiceCopy, writeServiceCan } from '../lib/services/copy-writer'
import { createServiceRoleClient } from '../supabase/serviceRole'

// The copy of the catalogue the phone's "Vault and connectors" shows (lib/services/copy-writer.ts).
//
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/service-copy.ts can [slug...] [--overwrite] [--write]
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/service-copy.ts translate [slug...] [--locale=fr,de] [--write]
//
// `can` writes the sentence of the services that have none (every one with `--overwrite`). `translate`
// translates `summary` and `can` into the languages a service lacks or whose English changed. Without
// `--write` nothing is stored, the run only prints. Add `--env-file=.env.profile.staging` after `.env`
// to target staging.

async function main() {
    const [command, ...rest] = process.argv.slice(2)
    const slugs = rest.filter(arg => !arg.startsWith('--'))
    const write = rest.includes('--write')
    const supabase = createServiceRoleClient()
    if (command === 'can') {
        const reports = await writeServiceCan(supabase, { slugs, overwrite: rest.includes('--overwrite'), write })
        for (const report of reports) console.log(`${report.slug}: ${report.can}`)
        console.log(`\n${reports.length} sentences${write ? ' written' : ' (dry run)'}`)
        return
    }
    if (command === 'translate') {
        const locales = rest.find(arg => arg.startsWith('--locale='))?.slice('--locale='.length).split(',')
        const reports = await translateServiceCopy(supabase, { slugs, locales, write })
        for (const report of reports) console.log(`${report.slug}: ${report.locales?.join(', ')}`)
        console.log(`\n${reports.length} services translated${write ? '' : ' (dry run)'}`)
        return
    }
    console.log('Usage: service-copy.ts can [slug...] [--overwrite] [--write] | translate [slug...] [--locale=fr,de] [--write]')
    process.exit(1)
}

main().catch(error => {
    console.error(error)
    process.exit(1)
})
