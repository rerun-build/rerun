'use server'

import { z } from 'zod'

import { requireActiveOrganization } from '@/ee/services/organization-context.service'
import { setOrganizationPasswordSignIn } from '@/ee/services/organization-settings.service'
import type { ActionFailure } from '@/lib/i18n/action-error'
import { refused } from './console-refusal'

// Off erases every password its clients set.
export async function setOrganizationPasswordSignInAction(on: boolean): Promise<{ ok: true } | ActionFailure> {
    try {
        const ctx = await requireActiveOrganization('owner')
        await setOrganizationPasswordSignIn(ctx, z.boolean().parse(on))
        return { ok: true }
    } catch (err) {
        return refused(err)
    }
}
