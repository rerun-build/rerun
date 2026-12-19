import { writeFileSync } from 'node:fs'
import { readCliModels } from '../../connections/cli-models.js'

// What the CLI listed for the live account, written where `RERUN_LIVE_MODELS_OUT` says: the daily
// watcher of the pins puts the list in the pull request of a bump.
export function writeListedModels(connectionId: string): void {
    const out = process.env.RERUN_LIVE_MODELS_OUT
    const reading = readCliModels(connectionId)
    if (out && reading) writeFileSync(out, `${JSON.stringify({ version: reading.version, models: reading.models }, null, 2)}\n`)
}
