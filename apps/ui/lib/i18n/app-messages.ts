import 'server-only'

import { getPageBrand } from '@/lib/brand/page'
import { cloudMessages } from '@rerun/cloud/messages'
import type { AppLocale } from '@rerun/i18n'
import { loadMessages } from '@rerun/i18n/messages'

// The packs of the other surfaces (the landing, the iOS app, the desktop app's own menus and pages,
// the emails and the pushes the server writes) never render here: kept out, they stay out of every
// page the app sends to the browser.
const OTHER_SURFACES = /^(landing|mobile|desktopApp$|emails$|push$)/

export async function appMessages(locale: AppLocale) {
    const [extra, brand] = await Promise.all([cloudMessages(locale), getPageBrand()])
    const all = await loadMessages(locale, [extra], brand.name)
    return Object.fromEntries(Object.entries(all).filter(([namespace]) => !OTHER_SURFACES.test(namespace))) as typeof all
}
