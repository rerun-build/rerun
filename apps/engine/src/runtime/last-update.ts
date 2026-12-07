import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { engineLastUpdateSchema, type EngineLastUpdate } from '@rerun/contracts'
import { dataDir, lastUpdatePath } from '../config/paths.js'
import { nowIso } from '../lib/ids.js'
import { buildCommit, isBuildCommit } from './build-info.js'

// What the last `rerun update` did, for `/health` to tell before the engine restarts (or fails to).
export type LastUpdate = EngineLastUpdate

export function readLastUpdate(): LastUpdate | null {
    const path = lastUpdatePath()
    if (!existsSync(path)) return null
    try {
        return engineLastUpdateSchema.parse(JSON.parse(readFileSync(path, 'utf8')))
    } catch {
        return null
    }
}

export function writeLastUpdate(entry: Omit<LastUpdate, 'at'>): LastUpdate {
    const full: LastUpdate = { ...entry, at: nowIso() }
    mkdirSync(dataDir(), { recursive: true })
    const target = lastUpdatePath()
    const tmp = `${target}.tmp`
    writeFileSync(tmp, `${JSON.stringify(full, null, 4)}\n`, 'utf8')
    renameSync(tmp, target)
    return full
}

// Called once the new build serves: an update that reached its restart and came back on the commit
// it installed is a success. One that came back on another commit is left as it is, for the hub to see.
export function settleLastUpdateOnBoot(): LastUpdate | null {
    const last = readLastUpdate()
    if (!last || last.status !== 'restarting') return last
    if (!last.commit || isBuildCommit(last.commit)) return writeLastUpdate({ status: 'success', commit: last.commit ?? buildCommit() })
    return writeLastUpdate({ status: 'error', commit: last.commit, error: `engine came back on ${buildCommit() ?? 'an unknown commit'} instead of ${last.commit}` })
}
