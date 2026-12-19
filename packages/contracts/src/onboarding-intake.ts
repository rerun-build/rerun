import { TEMPLATE_CATEGORIES, type TemplateCategory } from './template-display.js'

// What the welcome questions of the web and of the phone read an answer with. Pure, so both clients
// and their labs replay it without a network.

export function isTemplateCategory(value: string): value is TemplateCategory {
    return (TEMPLATE_CATEGORIES as readonly string[]).includes(value)
}

// Whether what has been typed so far is worth spending a read on. Deliberately not the server's own
// check: this runs on every keystroke, and the server checks again anyway.
const SITE = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/.*)?$/i

export function looksLikeSite(input: string): boolean {
    return SITE.test(input.trim())
}

// The shape of an address: something, an @, a domain with a dot. Nothing trimmed, no case folded, no
// length cap: each reader adds what its field needs. Same reasoning for a form: the hub checks it again.
export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function looksLikeEmail(input: string): boolean {
    return EMAIL_SHAPE.test(input.trim())
}

// Platforms people type instead of their own site: reading one describes the platform, not them.
// Every subdomain of these belongs to the platform itself (fr.linkedin.com, m.facebook.com).
const PLATFORM_DOMAINS = ['linkedin.com', 'lnkd.in', 'facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'x.com', 'twitter.com', 'tiktok.com', 'youtube.com', 'youtu.be', 'pinterest.com', 'threads.net', 'reddit.com', 'snapchat.com', 'whatsapp.com', 'wa.me', 'messenger.com', 't.me', 'telegram.org', 'discord.com', 'discord.gg', 'google.com', 'g.page', 'goo.gl']
// Page hosts: only the bare domain is the platform, a subdomain (acme.wixsite.com) is someone's own site.
const PAGE_HOSTS = new Set(['linktr.ee', 'wix.com', 'wixsite.com', 'squarespace.com', 'wordpress.com', 'blogspot.com', 'medium.com', 'substack.com', 'notion.site', 'carrd.co', 'github.io', 'shopify.com', 'myshopify.com'])

/** The platform an address points at (`linkedin.com` for `https://www.linkedin.com/company/acme`), or `null` for a site of its own. */
export function platformHost(input: string): string | null {
    const host = input
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .split(/[/?#:]/)[0]
        .replace(/^www\./, '')
    if (!host) return null
    if (PAGE_HOSTS.has(host)) return host
    return PLATFORM_DOMAINS.find(domain => host === domain || host.endsWith(`.${domain}`)) ?? null
}
