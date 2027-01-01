'use server'

import type { ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import { requireActiveOrganization, requireOrganizationContext } from '@/ee/services/organization-context.service'
import { loadOrganizationExpert, saveOrganizationExpert, submitOrganizationExpert, takeOrganizationExpertOff, type ExpertPatch } from '@/ee/services/organization-expert.service'
import type { ActionFailure } from '@/lib/i18n/action-error'

import { refused } from './console-refusal'

type Result<Answer = unknown> = ({ ok: true } & Answer) | ActionFailure

export async function loadOrganizationExpertAction(): Promise<Result<{ expert: ExpertProfile }>> {
    try {
        return { ok: true, expert: await loadOrganizationExpert(await requireOrganizationContext('owner')) }
    } catch (err) {
        return refused(err)
    }
}

export async function saveOrganizationExpertAction(patch: ExpertPatch): Promise<Result> {
    try {
        await saveOrganizationExpert(await requireActiveOrganization('owner'), patch)
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}

export async function submitOrganizationExpertAction(): Promise<Result> {
    try {
        await submitOrganizationExpert(await requireActiveOrganization('owner'))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}

export async function takeOrganizationExpertOffAction(): Promise<Result> {
    try {
        await takeOrganizationExpertOff(await requireActiveOrganization('owner'))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}
