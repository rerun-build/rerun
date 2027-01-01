'use server'

import { z } from 'zod'

import { requireActiveOrganization } from '@/ee/services/organization-context.service'
import { saveWorkspaceReplays } from '@/ee/services/organization-workspace-access.service'
import type { ActionFailure } from '@/lib/i18n/action-error'

import { refused } from './console-refusal'

type Result<T = unknown> = ({ ok: true } & T) | ActionFailure

const workspaceIdSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)

export async function saveWorkspaceReplaysAction(workspaceId: number, on: boolean): Promise<Result<{ replays: boolean }>> {
    try {
        return { ok: true, replays: await saveWorkspaceReplays(await requireActiveOrganization(), workspaceIdSchema.parse(workspaceId), z.boolean().parse(on)) }
    } catch (err) {
        return refused(err)
    }
}
