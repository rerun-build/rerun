import 'server-only'

import { PROVIDER_LABELS } from '@rerun/contracts'

import type { AlertHeadSubject } from '@/components/og/AlertEmailHead'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

import type { AlertHead } from './alert-head'

// What an alert's head draws, or null for an app the catalogue does not know. One it does not list (a paid app
// before its launch) is still the app the alert is about.
export async function alertHeadSubject(subject: AlertHead['subject']): Promise<{ subject: AlertHeadSubject; label: string } | null> {
    if (!subject) return { subject: { kind: 'state' }, label: '' }
    if ('provider' in subject) return { subject: { kind: 'provider', provider: subject.provider }, label: PROVIDER_LABELS[subject.provider] }
    const { data: app } = await selectMaybeSingle(createServiceRoleClient(), 'services', ['name', 'icon', 'category'] as const, { slug: subject.app })
    return app ? { subject: { kind: 'app', icon: app.icon, category: app.category ?? '' }, label: app.name } : null
}
