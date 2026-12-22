import { ROUTE_ID_PATTERN } from '@rerun/contracts'
import type { Href } from 'expo-router'

import { generalHref } from '@/components/chat/conversation-pages'
import { heldLinks } from '@/lib/held-link'

// A coworker's shortcut on the app's icon (Android), as push-portrait writes its link: the only links into
// a chat that name their workspace. The router opens a link where the phone is, so they wait here for the
// phone to be in that workspace.
export type ShortcutTarget = { id: string; workspaceId: number; href: Href }

const SHORTCUT_LINK = /^(?:rerun:\/)?\/chat\/(general|last)\?(.+)$/

function readLink(path: string): Omit<ShortcutTarget, 'id'> | null {
    const [, page, query] = SHORTCUT_LINK.exec(path) ?? []
    if (!page) return null
    const params = new URLSearchParams(query)
    const workspace = params.get('workspace')
    if (!workspace || !/^[1-9]\d*$/.test(workspace)) return null
    const workspaceId = Number(workspace)
    if (page === 'last') return { workspaceId, href: { pathname: '/chat/[id]', params: { id: 'last' } } }
    const agentId = params.get('to')
    return agentId && ROUTE_ID_PATTERN.test(agentId) ? { workspaceId, href: generalHref(agentId, null) } : null
}

const shortcuts = heldLinks<Omit<ShortcutTarget, 'id'>>('shortcut')

export function holdShortcut(path: string): boolean {
    const link = readLink(path)
    if (!link) return false
    shortcuts.hold(link)
    return true
}

export const forgetShortcut = shortcuts.forget
export const usePendingShortcut: () => ShortcutTarget | null = shortcuts.usePending
