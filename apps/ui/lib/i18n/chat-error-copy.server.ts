import 'server-only'

import { withoutCreditWords, type ChatErrorCopy } from '@rerun/contracts'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { getBrand } from '@/lib/brand/server'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'

import { recipientLocale } from './recipient-locale'
import { translatorFor } from './server-translator'

// What a stopped run says to the people of a workspace, on a push, in the inbox or in a list.
export async function chatErrorCopyFor(workspaceId: number, locale: Parameters<typeof translatorFor>[0], brandName: string): Promise<ChatErrorCopy> {
    const [t, { credits }] = await Promise.all([translatorFor(locale, 'chatErrors', brandName), workspaceFeaturesOf(workspaceId)])
    return credits ? t : withoutCreditWords(t)
}

// The same, for the member whose request is being answered.
export async function chatErrorCopyForCaller({ supabase, userId, workspace }: WorkspaceContext): Promise<ChatErrorCopy> {
    const [locale, brand] = await Promise.all([recipientLocale(supabase, userId, workspace.id), getBrand()])
    return chatErrorCopyFor(workspace.id, locale, brand.name)
}
