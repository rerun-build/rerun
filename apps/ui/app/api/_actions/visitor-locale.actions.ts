'use server'

import { failure, failureOf } from '@/lib/i18n/action-error'
import { writeLocaleCookie } from '@/lib/i18n/locale-cookie.server'
import { isStableLocale, type Locale } from '@rerun/i18n'
import type { ActionResult } from './space.actions'

// The language of someone who has not signed in yet, picked on the sign-in page: it lives in this
// device's cookie alone. Once signed in, a language chosen on the account comes first.
export async function updateVisitorLocaleAction(params: { locale: Locale | null }): Promise<ActionResult> {
    try {
        const { locale } = params
        if (locale !== null && !isStableLocale(locale)) return failure('unknownLanguage')
        await writeLocaleCookie(locale)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'changeLanguageFailed')
    }
}
