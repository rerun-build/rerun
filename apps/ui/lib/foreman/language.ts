import { isStableLocale, languageName, matchLocale, resolveLocale } from '@rerun/i18n'

import { localeCookieOf } from '@/lib/i18n/locale-cookie'

// The foreman answers in the user's language, and the first turn happens before anyone has typed
// enough for the model to tell. The browser already says it in Accept-Language, so that is the
// opening guess; once the conversation has started, what the user actually writes wins, and the
// settled value is stored on the profile rather than re-guessed on every turn.
export function preferredLanguage(header: string | null | undefined): string | null {
    const tag = (header ?? '')
        .split(',')
        .map(part => part.trim().split(';')[0])
        .find(Boolean)
    if (!tag) return null

    // A language with a pack is named as the packs name it: Chinese and Serbian with their script.
    const locale = matchLocale(tag)
    if (locale) return languageName(locale)
    try {
        return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag.split('-')[0]) ?? null
    } catch {
        return null
    }
}

// The language the app is shown in to an account that picked none, read as the app reads it
// (resolveLocale): the choice this device made, on the landing or on another account, then the
// first language of the browser that has a pack, else English. Chrome sends its list of preferred
// languages, not its own, so the two often disagree. A request that says neither has no guess.
export function shownLanguage(headers: Headers): string | null {
    const cookie = localeCookieOf(headers)
    const acceptLanguage = headers.get('accept-language')
    if (!cookie && !acceptLanguage) return null
    return languageName(resolveLocale({ cookie, acceptLanguage }))
}

// The language the account picked for the app, named as the prompt names it ("French"), or null
// while it follows the browser.
export function accountLanguage(locale: string | null | undefined): string | null {
    return isStableLocale(locale) ? languageName(locale) : null
}
