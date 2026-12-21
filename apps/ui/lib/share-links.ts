export const SHARE_NETWORKS = ['linkedin', 'x', 'whatsapp'] as const
export type ShareNetwork = (typeof SHARE_NETWORKS)[number]

export function xPostUrl(text: string, link: string): string {
    return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`
}

// LinkedIn reads only the link: its post is written by the person, from the page's preview.
export function linkedInShareUrl(link: string): string {
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`
}

export function networkShareUrl(network: ShareNetwork, { url, text }: { url: string; text: string }): string {
    if (network === 'linkedin') return linkedInShareUrl(url)
    if (network === 'x') return xPostUrl(text, url)
    return `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`
}
