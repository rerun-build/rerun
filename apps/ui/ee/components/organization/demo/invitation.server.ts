import 'server-only'

import { getLocale } from 'next-intl/server'

import { renderInvitationPreview } from '@/ee/lib/organizations/invitation-preview.server'

import { APP_URL, BRAND } from './fixtures'

const rendered = new Map<string, Promise<string>>()

// The invitation a new client's admin gets, as the console's own page makes it, rendered once per
// language. Its pictures point at the agency's make-believe address: they come from this app, which
// serves the same files.
export async function demoInvitation(): Promise<string> {
    const locale = await getLocale()
    let html = rendered.get(locale)
    if (!html) {
        html = renderInvitationPreview(BRAND, locale).then(email => email.replaceAll(`${APP_URL}/email/`, '/email/'))
        html.catch(() => rendered.delete(locale))
        rendered.set(locale, html)
    }
    return html
}
