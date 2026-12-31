'use client'

import { useClientValue } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { desktopServiceSignInAvailable } from '@/lib/desktop-shell/service-sign-in'
import { useCopy } from '@/lib/use-copy'

// A sign-in link on its way to the clipboard. The copy has to start inside the click, while the link
// only exists once the app is installed: like the popup of the web, it is opened on the click and
// filled in later.
export type PendingLink = { url: Promise<string>; fill: (url: string) => void; drop: () => void; dropped: AbortSignal }

function pendingLink(): PendingLink {
    const dropping = new AbortController()
    let fill: (url: string) => void = () => {}
    const url = new Promise<string>((resolve, reject) => {
        fill = resolve
        dropping.signal.addEventListener('abort', () => reject(new Error('Sign-in dropped')))
    })
    return { url, fill, drop: () => dropping.abort(), dropped: dropping.signal }
}

// How a click starts a sign-in: in the window it opened, or through a link it copies.
export type SignInStart = { popup: Window | null; link?: PendingLink }

export function dropSignIn(start: SignInStart | null | undefined): void {
    start?.popup?.close()
    start?.link?.drop()
}

// Only the desktop app is handed a sign-in back from any browser of the machine; on the web it ends
// in the browser that started it (RER-1788).
export function useSignInLinkOffered(): boolean {
    return useClientValue(desktopServiceSignInAvailable, false)
}

export function useCopySignInLink(): { copied: boolean; copyLink: () => PendingLink } {
    const t = useTranslations('services.connectLink')
    const { copied, copy } = useCopy()
    const copyLink = () => {
        const link = pendingLink()
        const written = copy(link.url)
        // A link that was never made has its own error, on the card.
        link.url.then(
            async () => {
                if (!(await written)) toast.error(t('copyFailed'))
            },
            () => {},
        )
        return link
    }
    return { copied, copyLink }
}
