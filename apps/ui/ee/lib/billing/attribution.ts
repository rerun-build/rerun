import { ATTRIBUTION_COOKIE } from '@rerun/analytics'
import { cookies } from 'next/headers'

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'] as const

const STRIPE_METADATA_VALUE_MAX = 500

// The UTMs a buyer first arrived with, on the subscription that bills them, so a trial and every
// payment after it can be traced back to the ad or the post that brought them. Spread like the
// affiliate referral: a visitor with no UTM leaves no empty key behind. The cookie is written by
// the browser, so anything it holds is read as untrusted text.
export async function attributionMetadata(): Promise<Record<string, string>> {
    const raw = (await cookies()).get(ATTRIBUTION_COOKIE)?.value
    if (!raw) return {}

    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        return {}
    }
    if (!parsed || typeof parsed !== 'object') return {}

    const metadata: Record<string, string> = {}
    for (const key of UTM_KEYS) {
        const value = (parsed as Record<string, unknown>)[key]
        if (typeof value === 'string' && value.trim()) metadata[key] = value.trim().slice(0, STRIPE_METADATA_VALUE_MAX)
    }
    return metadata
}
