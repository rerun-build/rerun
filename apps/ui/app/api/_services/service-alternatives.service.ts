import 'server-only'

import { ALTERNATIVE_THRESHOLD, MAX_OFFERED_ALTERNATIVES } from '@/lib/services/alternatives'
import type { ServiceAlternative } from '@/lib/services/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'
import { currentServiceSlug } from './service-editions.service'

// The best replacements for each slug, strongest first. Disabled services drop out here rather
// than in the pair table, which keeps pointing at them.
export async function getServiceAlternatives(slugs: string[]): Promise<Record<string, ServiceAlternative[]>> {
    if (slugs.length === 0) return {}
    const supabase = createServiceRoleClient()
    const { data: pairs } = await selectMany(supabase, 'service_alternatives', ['service_slug', 'alternative_slug'] as const, { service_slug: { in: slugs }, probability: { gte: ALTERNATIVE_THRESHOLD } }, { column: 'probability', ascending: false })
    if (!pairs?.length) return {}
    const current = new Map(await Promise.all([...new Set(pairs.map(p => p.alternative_slug))].map(async slug => [slug, await currentServiceSlug(slug)] as const)))
    const { data: services } = await selectMany(supabase, 'services', ['slug', 'name', 'category', 'icon'] as const, { slug: { in: [...new Set(current.values())] }, enabled: true })
    const bySlug = new Map((services ?? []).map(s => [s.slug, s]))
    const alternatives: Record<string, ServiceAlternative[]> = {}
    for (const { service_slug, alternative_slug } of pairs) {
        const service = bySlug.get(current.get(alternative_slug) ?? alternative_slug)
        const list = (alternatives[service_slug] ??= [])
        if (service && list.length < MAX_OFFERED_ALTERNATIVES) list.push(service)
    }
    return alternatives
}
