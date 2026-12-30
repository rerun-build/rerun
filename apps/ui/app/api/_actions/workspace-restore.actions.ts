'use server'

import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { readRestoreStage } from '@/app/api/_services/workspace-restore.service'
import type { RestoreStage } from '@rerun/contracts'

// `workspace_archives` is service-role only: the restoring banner learns its stage through here,
// and never sees the archive row itself.
export async function getWorkspaceRestoreStageAction(): Promise<RestoreStage | null> {
    return readRestoreStage(await requireWorkspaceId())
}
