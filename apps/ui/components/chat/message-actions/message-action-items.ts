import type { ComponentType } from 'react'

import { AudioWaveformIcon, CopyIcon, ForkIcon, LinkIcon, MonitorIcon, PencilIcon, RefreshCcwIcon, SquareIcon, Trash2Icon } from '@/lib/icons'
import { isActionOffered, type MessageAction } from '@/lib/chat/message-actions'

export type MessageActionItem = {
    action: MessageAction
    icon: ComponentType<{ className?: string }>
    // Why the action is off, said in its tooltip. Absent, it runs.
    disabledReason?: string
    // In the right-click menu only, not in the bar under the selected message.
    menuOnly?: boolean
    // What the action reads as for now, in place of its own name: Read aloud while the message is read.
    label?: 'stopReading'
}

// `offered`: the actions this chat knows how to run, all of them when absent. `appLink`: the page runs in
// the desktop app, whose own link can be copied wherever Copy link is offered. `reading`: the message
// is being read out loud, and Read aloud stops it. `callHeld`: a call speaks in the page, and nothing is read.
export type MessageActionAvailability = { isUser: boolean; editBlockedReason?: string; changeBlockedReason?: string; offered?: readonly MessageAction[]; appLink?: boolean; reading?: boolean; callHeld?: boolean }

// The same actions, in the same order, in the bar under a selected message and in its menu.
export function messageActionItems({ isUser, editBlockedReason, changeBlockedReason, offered, appLink = false, reading = false, callHeld = false }: MessageActionAvailability): MessageActionItem[] {
    const items: MessageActionItem[] = [
        isUser ? { action: 'edit', icon: PencilIcon, disabledReason: changeBlockedReason ?? editBlockedReason } : { action: 'regenerate', icon: RefreshCcwIcon, disabledReason: changeBlockedReason },
        ...(isUser || callHeld ? [] : [reading ? ({ action: 'readAloud', icon: SquareIcon, label: 'stopReading', menuOnly: true } as const) : ({ action: 'readAloud', icon: AudioWaveformIcon, menuOnly: true } as const)]),
        { action: 'copy', icon: CopyIcon },
        { action: 'link', icon: LinkIcon },
        ...(appLink ? [{ action: 'appLink', icon: MonitorIcon, menuOnly: true } as const] : []),
        { action: 'fork', icon: ForkIcon },
        { action: 'delete', icon: Trash2Icon, disabledReason: changeBlockedReason },
    ]
    return items.filter(item => isActionOffered(item.action, offered))
}
