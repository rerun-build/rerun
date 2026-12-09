import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { selectMany } from '@/supabase/supabase-helpers'
import type { LibraryCreator } from './library'

const CREATOR_COLUMNS = ['id', 'slug', 'name', 'avatar_url'] as const

// The byline of every listed template in two reads rather than two per card. An account points at
// its fiche rather than the other way around, hence the hop through `users`. A fiche still in draft
// does not sign, the same rule the public template page follows.
export async function loadLibraryCreators(supabase: SupabaseClient<Database>, creatorIds: string[]): Promise<Map<string, LibraryCreator>> {
    const creators = new Map<string, LibraryCreator>()
    const ids = [...new Set(creatorIds)]
    if (ids.length === 0) return creators

    const { data: accounts } = await selectMany(supabase, 'users', ['id', 'expert_profile_id'] as const, { id: ids })
    const profileByAccount = new Map((accounts ?? []).filter(account => account.expert_profile_id).map(account => [account.id, account.expert_profile_id as string]))
    if (profileByAccount.size === 0) return creators

    const { data: experts } = await selectMany(supabase, 'experts', CREATOR_COLUMNS, { id: [...new Set(profileByAccount.values())], status: 'published' })
    const expertById = new Map((experts ?? []).map(expert => [expert.id, { slug: expert.slug, name: expert.name, avatarUrl: expert.avatar_url }]))

    for (const [accountId, profileId] of profileByAccount) {
        const creator = expertById.get(profileId)
        if (creator) creators.set(accountId, creator)
    }
    return creators
}
