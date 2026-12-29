import 'server-only'

import { cache } from 'react'
import { readWorkspaceSettings, type Brand } from '@rerun/contracts'

import type { DocsReader } from '@/lib/brand/docs'
import { helpCenterContent, type HelpCenterContent } from '@/lib/brand/help-center'
import { loadDocsExport } from '@/lib/foreman/search-docs'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

const KEPT_COPIES = 50
const copies = new Map<string, HelpCenterContent>()

// The help center and the changelog are public, so they read for no workspace in particular: they say what
// the organization gives a new client workspace, and its Chief of Staff only when that one has it.
export async function organizationReader(organizationId: string): Promise<DocsReader> {
    const supabase = createServiceRoleClient()
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['workspace_defaults'] as const, { id: organizationId })
    if (error) throw new Error(error.message)
    return { chiefOfStaff: readWorkspaceSettings(data?.workspace_defaults).features.chiefOfStaff }
}

// Rewritten once per export, brand and reader rather than at every page and every search.
export const organizationHelpCenter = cache(async (organizationId: string, brand: Brand): Promise<HelpCenterContent> => {
    const [{ text, readAt }, reader] = await Promise.all([loadDocsExport(), organizationReader(organizationId)])
    const key = `${organizationId}:${readAt}:${reader.chiefOfStaff}:${JSON.stringify(brand)}`
    const kept = copies.get(key)
    if (kept) return kept

    const content = helpCenterContent(text, brand, reader)
    for (const stale of [...copies.keys()].filter(other => other.startsWith(`${organizationId}:`))) copies.delete(stale)
    const oldest = copies.size >= KEPT_COPIES ? copies.keys().next().value : undefined
    if (oldest) copies.delete(oldest)
    copies.set(key, content)
    return content
})
