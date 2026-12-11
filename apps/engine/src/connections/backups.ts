import { NO_BOX_BACKUPS, RERUN_CONNECTION_ID, boxBackupsSchema, type BoxDefaultModel } from '@rerun/contracts'
import { productText } from '../brand/brand.js'
import { boxBackupsPath } from '../config/paths.js'
import { jsonFileStore } from './json-file-store.js'
import { findConnection } from './registry.js'
import { servesModel } from './resolve.js'

// A missing file is a box that set no backup, which is every box until someone adds one. An unreadable
// list fails runs exactly as they failed before backups existed.
const backupsFile = jsonFileStore(boxBackupsPath, boxBackupsSchema, NO_BOX_BACKUPS)
export const readBoxBackups = backupsFile.read
export const writeBoxBackups = backupsFile.write
export const clearBoxBackups = backupsFile.clear

export async function dropConnectionBackups(connectionId: string): Promise<void> {
    const current = await readBoxBackups()
    const backups = current.backups.filter(backup => backup.connectionId !== connectionId)
    if (backups.length !== current.backups.length) await writeBoxBackups({ ...current, backups })
}

export type BackupChainRefusal = { error: string; status: 400 | 404 }

// The rules of a chain, the box's or a coworker's own: every model once, each one served by a
// connection the box holds, and never the Rerun credit, which is its own switch.
export async function refuseBackupChain(chain: readonly BoxDefaultModel[]): Promise<BackupChainRefusal | null> {
    const seen = new Set<string>()
    for (const { connectionId, model } of chain) {
        if (connectionId === RERUN_CONNECTION_ID) return { error: productText('The Rerun credit is its own switch, not a backup'), status: 400 }
        const key = `${connectionId}\n${model}`
        if (seen.has(key)) return { error: `${model} is already a backup`, status: 400 }
        seen.add(key)
        const connection = await findConnection(connectionId)
        if (!connection) return { error: 'connection not found', status: 404 }
        if (!servesModel(connection, model)) return { error: `This connection does not offer ${model}`, status: 400 }
    }
    return null
}
