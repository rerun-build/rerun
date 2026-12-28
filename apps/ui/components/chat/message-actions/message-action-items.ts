import type { ComponentType } from 'react'

import { CopyIcon, ForkIcon, LinkIcon, MonitorIcon, PencilIcon, RefreshCcwIcon, Trash2Icon } from '@/lib/icons'
import { isActionOffered, type MessageAction } from '@/lib/chat/message-actions'

export type MessageActionItem = {
    action: MessageAction
    icon: ComponentType<{ className?: string }>
    // Why the action is off, said in its tooltip. Absent, it runs.
    disabledReason?: string
    // In the right-click menu only, not in the bar under the selected message.
    menuOnly?: boolean
}

// `offered`: the actions this chat knows how to run, all of them when absent. `appLink`: the page runs in
// the desktop app, whose own link can be copied wherever Copy link is offered.
export type MessageActionAvailability = { isUser: boolean; editBlockedReason?: string; changeBlockedReason?: string; offered?: readonly MessageAction[]; appLink?: boolean }

// The same actions, in the same order, in the bar under a selected message and in its menu.
export function messageActionItems({ isUser, editBlockedReason, changeBlockedReason, offered, appLink = false }: MessageActionAvailability): MessageActionItem[] {
    const items: MessageActionItem[] = [
        isUser ? { action: 'edit', icon: PencilIcon, disabledReason: changeBlockedReason ?? editBlockedReason } : { action: 'regenerate', icon: RefreshCcwIcon, disabledReason: changeBlockedReason },
        { action: 'copy', icon: CopyIcon },
        { action: 'link', icon: LinkIcon },
        ...(appLink ? [{ action: 'appLink', icon: MonitorIcon, menuOnly: true } as const] : []),
        { action: 'fork', icon: ForkIcon },
        { action: 'delete', icon: Trash2Icon, disabledReason: changeBlockedReason },
    ]
    return items.filter(item => isActionOffered(item.action, offered))
}
