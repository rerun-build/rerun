import type { MouseEvent } from 'react'

import { readLinkTarget } from '@/lib/browser/link-target'
import { isDesktopShell } from '@/lib/desktop-shell/client'
import { useBrowserWindowsStore } from '@/stores/browser-windows.store'

// A link of the chat (its text, its sources) opens in Rerun's browser window when the person chose it
// on the web. A click with a modifier keeps the browser's own new tab, and the desktop app decides on
// its side from its own setting.
export function openChatLinkInRerun(event: MouseEvent<HTMLElement>): void {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href]')
    if (!anchor || !/^https?:$/.test(anchor.protocol) || anchor.origin === window.location.origin) return
    if (isDesktopShell() || readLinkTarget() !== 'app') return
    event.preventDefault()
    useBrowserWindowsStore.getState().openLink(anchor.href, anchor.textContent?.trim() || undefined)
}
