'use server'

import { getLocale } from 'next-intl/server'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { startKickoff, type KickoffResult } from '@/app/api/_services/kickoff.service'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import { preferredLanguage } from '@/lib/foreman/language'

// `introName`: the coworker has no job to start on, so it introduces itself under that name, in the
// language the app is read in.
export async function startKickoffAction(agentId: string, input: { kickoff?: string; description?: string; introName?: string }): Promise<KickoffResult> {
    const { introName, ...brief } = input
    const intro = introName ? { name: introName, language: preferredLanguage(await getLocale()) ?? undefined } : undefined
    return startKickoff(agentId, { ...brief, ...(intro && { intro }) }, await messageAuthorOf(await requireWorkspaceContext()))
}
