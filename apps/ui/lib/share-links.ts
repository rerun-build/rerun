export function xPostUrl(text: string, link: string): string {
    return `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(link)}`
}

export function linkedInShareUrl(link: string): string {
    return `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`
}
