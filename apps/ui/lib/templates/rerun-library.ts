import 'server-only'

import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { LIBRARY_COLUMNS, toLibraryTemplates, type LibraryRow, type LibraryTemplate } from './library'

const LISTED = { status: 'published', show_in_library: true, organization_id: { isNull: true } } as const

const COPIED_COLUMNS = ['id', 'slug', 'title', 'tagline', 'long_description', 'category', 'tags', 'connectors', 'setup_minutes', 'agents', 'agent_archives'] as const

// The templates Rerun publishes, the same for everyone: the ones with coworkers to install.
export async function readRerunLibrary(): Promise<LibraryTemplate[]> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'templates', LIBRARY_COLUMNS, LISTED, { column: 'published_at', ascending: false })
    if (error) throw new Error(error.message)
    return toLibraryTemplates((data ?? []) as LibraryRow[]).filter(template => template.archiveAgentNames.length > 0)
}

// One of them, whole. Null for a draft or an organization's own.
export async function readRerunTemplate(templateId: string) {
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'templates', COPIED_COLUMNS, { ...LISTED, id: templateId })
    if (error) throw new Error(error.message)
    return data
}
