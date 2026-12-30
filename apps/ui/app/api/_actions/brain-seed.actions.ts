'use server'

import { contextCan, requirePermission } from '@/app/api/_auth/permissions'
import { requestCompanyBrainSeed } from '@/lib/brain/request-seed'
import { companySiteUrl } from '@/lib/company/firecrawl'
import { readAnswers, writeAnswers } from '@/lib/foreman/profile'
import { failure, type ActionFailure } from '@/lib/i18n/action-error'

export type SeedCompanyBrainResult = { ok: true } | ActionFailure

const DOUBLE_CLICK_WINDOW_MS = 60_000

// Without a website, the one already given at onboarding is explored again.
export async function seedCompanyBrainAction(website?: string): Promise<SeedCompanyBrainResult> {
    const ctx = await requirePermission('brain.edit')
    const answers = await readAnswers(ctx)

    const typed = website?.trim()
    const url = companySiteUrl(typed || answers.company_url || '')
    if (!url) return failure(typed ? 'notAWebsiteAddress' : 'addWebsiteFirst')

    const replaces = typed && url !== answers.company_url
    // The address belongs to the workspace: whoever edits the Brain may give the first one, not change it.
    if (replaces && answers.company_url && !contextCan(ctx, 'workspace.settings')) return failure('missingPermission')
    if (replaces) await writeAnswers(ctx, { ...answers, company_url: url }, false)

    // Each press is a new run, except a second one inside the same minute.
    const window = Math.floor(Date.now() / DOUBLE_CLICK_WINDOW_MS)
    // A fresh exploration too: the one the onboarding ran is what is being asked to be read again.
    const requested = await requestCompanyBrainSeed(ctx.workspace.id, `brain-seed-${ctx.workspace.id}-${window}`, `company-explore-reseed-${ctx.workspace.id}-${window}`)
    return requested ? { ok: true } : failure('startReadingWebsiteFailed')
}
