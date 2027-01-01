import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '@/app/api/database.types'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// Pages of the site next to the profiles, which the address of one would never reach.
const TAKEN_BY_THE_SITE = new Set(['program', 'unsubscribe'])

export async function freeExpertSlug(supabase: SupabaseClient<Database>, base: string): Promise<string> {
    const root = base || 'expert'
    for (let i = 1; i < 100; i++) {
        const slug = i === 1 ? root : `${root}-${i}`
        if (TAKEN_BY_THE_SITE.has(slug)) continue
        const { data, error } = await selectMaybeSingle(supabase, 'experts', ['id'] as const, { slug })
        if (error) throw new Error(`Could not check the slug "${slug}": ${error.message}`)
        if (!data) return slug
    }
    throw new Error(`Could not find a free slug for "${root}"`)
}
