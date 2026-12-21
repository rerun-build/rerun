'use server'

import { z } from 'zod'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { readCoworkerShareDraft, shareCoworker, unshareCoworker } from '@/app/api/_services/coworker-share.service'
import type { CoworkerShareDraft } from '@/lib/coworker-share/stats'

const agentIdSchema = z.string().uuid()

export async function readCoworkerShareAction(agentId: string): Promise<CoworkerShareDraft> {
    return readCoworkerShareDraft(await requireWorkspaceContext(), agentIdSchema.parse(agentId))
}

export async function shareCoworkerAction(agentId: string): Promise<string> {
    return shareCoworker(await requireWorkspaceContext(), agentIdSchema.parse(agentId))
}

export async function unshareCoworkerAction(agentId: string): Promise<void> {
    return unshareCoworker(await requireWorkspaceContext(), agentIdSchema.parse(agentId))
}
