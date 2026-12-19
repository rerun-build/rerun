// Every visit a lifecycle email brings back is told apart in PostHog by `ref=email&em=<sequence>`,
// read off `$current_url`, the way the WhatsApp buttons carry `ref=whatsapp&wa=<template>`. Only
// the app's own links: an image, a Stripe invoice or a video stay as they are, and so does the
// unsubscribe link, which is not a visit.

const UNTRACKED_PATHS = ['/unsubscribe']
// Only the anchors: React also writes a `<link rel="preload">` per image, whose href has to stay the
// image's own URL.
const ANCHOR = /<a\b[^>]*>/g
const HREF = /href="([^"]*)"/
// The full stop or comma that ends a sentence after a URL is not part of it.
const TEXT_URL = /https?:\/\/[^\s\])>"]*[^\s\])>".,;:!?]/g

function tagged(raw: string, origin: string, sequence: string): string {
    let url: URL
    try {
        url = new URL(raw)
    } catch {
        return raw
    }
    if (url.origin !== origin || UNTRACKED_PATHS.some(path => url.pathname.startsWith(path))) return raw
    // A `ref` the link already carries says more than ours.
    if (!url.searchParams.has('ref')) url.searchParams.set('ref', 'email')
    url.searchParams.set('em', sequence)
    return url.toString()
}

export function tagAppLinks(email: { html: string; text: string }, appUrl: string, sequence: string): { html: string; text: string } {
    const origin = new URL(appUrl).origin
    const html = email.html.replace(ANCHOR, anchor =>
        anchor.replace(HREF, (attribute, value: string) => {
            const raw = value.replaceAll('&amp;', '&')
            const link = tagged(raw, origin, sequence)
            return link === raw ? attribute : `href="${link.replaceAll('&', '&amp;')}"`
        }),
    )
    const text = email.text.replace(TEXT_URL, url => tagged(url, origin, sequence))
    return { html, text }
}
