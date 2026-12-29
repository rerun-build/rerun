'use server'

import { checkWorkspaceCoworkerDomain, removeWorkspaceCoworkerDomain, setWorkspaceCoworkerDomain } from '@rerun/cloud/coworker-domain.server'
import { z } from 'zod'

import { requirePermission } from '@/app/api/_auth/permissions'
import { readCoworkerDomainPage, type CoworkerDomainPage } from '@/app/api/_services/coworker-domain.service'
import { failureOf, type ActionFailure } from '@/lib/i18n/action-error'

type Done = { ok: true } | ActionFailure

// Read and changed by whoever changes the workspace settings: the addresses of every coworker show here.
export async function loadCoworkerDomainAction(): Promise<{ ok: true; page: CoworkerDomainPage } | ActionFailure> {
    try {
        const { workspace } = await requirePermission('workspace.settings', 'adminOnlySettings')
        return { ok: true, page: await readCoworkerDomainPage(workspace) }
    } catch (err) {
        return failureOf(err)
    }
}

const domainSchema = z.string().trim().min(1).max(253)

export async function addCoworkerDomainAction(domain: string): Promise<Done> {
    try {
        const { workspace } = await requirePermission('workspace.settings', 'adminOnlySettings')
        await setWorkspaceCoworkerDomain(workspace.id, domainSchema.parse(domain))
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

const checkSchema = z.object({ askAgain: z.boolean() }).partial().optional()

export async function checkCoworkerDomainAction(options?: { askAgain?: boolean }): Promise<Done> {
    try {
        const { workspace } = await requirePermission('workspace.settings', 'adminOnlySettings')
        await checkWorkspaceCoworkerDomain(workspace.id, checkSchema.parse(options))
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}

export async function removeCoworkerDomainAction(): Promise<Done> {
    try {
        const { workspace } = await requirePermission('workspace.settings', 'adminOnlySettings')
        await removeWorkspaceCoworkerDomain(workspace.id)
        return { ok: true }
    } catch (err) {
        return failureOf(err)
    }
}
