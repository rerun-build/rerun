import type { RestoreStage } from '@rerun/contracts'

import type { Database } from '@/app/api/database.types'

type ArchiveStatus = Database['public']['Enums']['workspace_archive_status']

// As the banner of a paying workspace tells it. A restore that could not land (no machine free, a
// failed job) is tried again by the teardown; one whose canary refused the engine is left to a human,
// so the banner must not promise it comes back on its own.
export function restoreStageOf(archive: { status: ArchiveStatus; error_message: string | null } | null, hasMachine: boolean): RestoreStage {
    if (!archive) return 'machine'
    if (archive.status === 'restoring') return hasMachine ? 'data' : 'machine'
    // Restored but still flagged: the agents are being switched back on, unless the canary refused
    // the engine.
    if (archive.status === 'restored') return archive.error_message ? 'failed' : 'agents'
    if (archive.status === 'archived' && archive.error_message?.startsWith('Restore failed')) return 'waiting'
    return 'machine'
}
