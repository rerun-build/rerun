import { RERUN_BRAND, type Brand, type ChangelogLevel } from '@rerun/contracts'

import type { Json } from '@/app/api/database.types'
import { losesInRewrite, rewriteDocs, type DocsReader } from '@/lib/brand/docs'
import { helpArticlePaths, keepHelpLinks, openHelpLinks } from '@/lib/brand/help-center'
import { helpCenterUrl } from '@/lib/brand/links'

import { changelogEnglishText, localizedChangelogText, type ChangelogText } from './translations'

type ClientEntry = ChangelogText & { translations: Json; level: ChangelogLevel }

// A call to action alone on its line, to a page of Rerun: without its address it would be words that lead nowhere.
const RERUN_CALL_TO_ACTION = /^\[[^\]\n]+\]\((?:https?:\/\/(?:[\w-]+\.)*rerun\.build|\/)[^)\n]*\)\s*$/gim
// The verb `rewriteDocs` reads in "Reruns" is, in another language, the name of the product with an ending.
const MISREAD_NAME = /\bre-run/i

function rewrite(text: string, brand: Brand, reader: DocsReader, helpUrl: string | null): string {
    const rewritten = rewriteDocs(text, brand, reader)
    return helpUrl ? openHelpLinks(rewritten, helpUrl) : rewritten
}

// An entry as the clients of an organization read it: the brand's name, no price, no address of Rerun, and
// its guide at the organization's help center. Null when nothing is left to say. The filter reads English:
// a translation is served only when it left nothing of the English out, the filtered English otherwise.
export function clientChangelogText(entry: ClientEntry, locale: string, brand: Brand, reader: DocsReader): ChangelogText | null {
    const helpUrl = brand.links.docs ? null : helpCenterUrl(brand)
    const articles = helpUrl ? helpArticlePaths(reader) : new Set<string>()
    const linked = (text: ChangelogText): ChangelogText => ({ ...text, body_md: keepHelpLinks(text.body_md, '', articles).replace(RERUN_CALL_TO_ACTION, '') })
    const renamed = (text: ChangelogText): ChangelogText => ({
        title: rewrite(text.title, brand, reader, null),
        body_md: rewrite(text.body_md, brand, reader, helpUrl),
        image_alt: text.image_alt && (rewrite(text.image_alt, brand, reader, null) || null),
    })
    const loses = ({ title, body_md }: ChangelogText) => losesInRewrite(title, brand, reader) || losesInRewrite(body_md, brand, reader)

    const source = linked(changelogEnglishText(entry))
    const english = renamed(source)
    if (losesInRewrite(source.title, brand, reader) || (entry.level !== 'fix' && !english.body_md)) return null

    const translated = linked(localizedChangelogText(entry, locale))
    if (translated.title === source.title && translated.body_md === source.body_md) return english
    if (loses(source) || loses(translated)) return english
    const localized = renamed(translated)
    return MISREAD_NAME.test(`${localized.title}\n${localized.body_md}`) ? english : localized
}

const ANY_AGENCY: Brand = { ...RERUN_BRAND, organizationId: 'any', name: 'Acme', appUrl: 'https://app.acme.example' }

// Whether the clients of an organization, whichever it is, would find something to read in it.
export function speaksToClients(entry: Pick<ChangelogText, 'title' | 'body_md'> & { level: ChangelogLevel }, reader: Omit<DocsReader, 'chiefOfStaff'>): boolean {
    return clientChangelogText({ ...entry, image_alt: null, translations: {} }, 'en', ANY_AGENCY, { ...reader, chiefOfStaff: true }) !== null
}
