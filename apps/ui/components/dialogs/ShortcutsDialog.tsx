'use client'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { KeyboardIcon } from '@/lib/icons'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { useModKeyLabel } from '@/hooks/useModKeyLabel'
import { useShortcutsStore } from '@/stores/shortcuts.store'
import { useForemanName } from '@/hooks/useForemanName'
import { useTranslations } from 'next-intl'
import { type EnterKeyMode, useEnterKey } from '@/lib/chat/enter-key'
import { useHasChiefOfStaff } from '@/components/foreman/useHasChiefOfStaff'

type ShortcutAction = 'controlCenter' | 'searchConversations' | 'preferences' | 'askRerun' | 'askRerunAnywhere' | 'holdToTalk' | 'searchInPage' | 'newConversation' | 'closeTab' | 'sendMessage' | 'newLine' | 'sendNow' | 'selectMessage' | 'editMessage' | 'regenerateReply' | 'quoteSelection' | 'copyMessage' | 'copyMessageLink' | 'deleteMessage' | 'deselectMessage' | 'previousFile' | 'nextFile' | 'zoomIn' | 'zoomOut' | 'fitBoard' | 'fitBox'
type Shortcut = { keys: string[]; action: ShortcutAction }
type ShortcutGroup = { title: 'general' | 'chat' | 'files' | 'board'; shortcuts: Shortcut[] }

// What speaks to the Chief of Staff, gone where the workspace has none.
const CHIEF_OF_STAFF_ACTIONS: ReadonlySet<ShortcutAction> = new Set(['askRerun', 'askRerunAnywhere', 'holdToTalk'])

// Where Enter starts a new line, ⌘↵ sends and queues during a run: sending now is left to the queued strip.
function sendShortcuts(mod: string, enterKey: EnterKeyMode): Shortcut[] {
    if (enterKey === 'newline') {
        return [
            { keys: [mod, 'Enter'], action: 'sendMessage' },
            { keys: ['Enter'], action: 'newLine' },
        ]
    }
    return [
        { keys: ['Enter'], action: 'sendMessage' },
        { keys: ['Shift', 'Enter'], action: 'newLine' },
        { keys: [mod, 'Enter'], action: 'sendNow' },
    ]
}

function buildGroups(mod: string, chiefOfStaff: boolean, enterKey: EnterKeyMode): ShortcutGroup[] {
    const groups: ShortcutGroup[] = [
        {
            title: 'general',
            shortcuts: [
                { keys: [mod, 'F'], action: 'controlCenter' },
                { keys: [mod, 'P'], action: 'searchConversations' },
                { keys: [mod, ','], action: 'preferences' },
                { keys: [mod, 'K'], action: 'askRerun' },
                { keys: [mod === '⌘' ? '⌃' : 'Ctrl', '×2'], action: 'askRerunAnywhere' },
                { keys: ['Space'], action: 'holdToTalk' },
                { keys: [mod, 'F', '×2'], action: 'searchInPage' },
            ],
        },
        {
            title: 'chat',
            shortcuts: [
                { keys: [mod, 'K'], action: 'newConversation' },
                { keys: [mod, '⌫'], action: 'closeTab' },
                ...sendShortcuts(mod, enterKey),
                { keys: ['↑', '↓'], action: 'selectMessage' },
                { keys: ['E'], action: 'editMessage' },
                { keys: ['R'], action: 'regenerateReply' },
                { keys: ['R'], action: 'quoteSelection' },
                { keys: ['C'], action: 'copyMessage' },
                { keys: ['L'], action: 'copyMessageLink' },
                { keys: ['⌫'], action: 'deleteMessage' },
                { keys: ['Esc'], action: 'deselectMessage' },
            ],
        },
        {
            title: 'files',
            shortcuts: [
                { keys: ['←'], action: 'previousFile' },
                { keys: ['→'], action: 'nextFile' },
            ],
        },
        {
            title: 'board',
            shortcuts: [
                { keys: ['+'], action: 'zoomIn' },
                { keys: ['−'], action: 'zoomOut' },
                { keys: ['0'], action: 'fitBoard' },
                { keys: ['1', '…', '9'], action: 'fitBox' },
            ],
        },
    ]
    return chiefOfStaff ? groups : groups.map(group => ({ ...group, shortcuts: group.shortcuts.filter(shortcut => !CHIEF_OF_STAFF_ACTIONS.has(shortcut.action)) }))
}

export function ShortcutsDialog() {
    const t = useTranslations('dialogs.shortcuts')
    const foremanName = useForemanName()
    const { open, setOpen } = useShortcutsStore()
    const mod = useModKeyLabel()

    const groups = buildGroups(mod, useHasChiefOfStaff(), useEnterKey())

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent className="sm:max-w-md">
                <DialogHeaderBar icon={KeyboardIcon} title={t('title')} description={t('description')} />

                <div className="flex flex-col gap-5 py-2">
                    {groups.map(group => (
                        <PanelSection key={group.title} label={t(`groups.${group.title}`)}>
                            <PanelList>
                                {group.shortcuts.map((sc, i) => (
                                    <PanelRow
                                        key={i}
                                        title={t(`actions.${sc.action}`, foremanName)}
                                        actions={sc.keys.map((k, j) => (
                                            <Kbd key={j}>{k}</Kbd>
                                        ))}
                                    />
                                ))}
                            </PanelList>
                        </PanelSection>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    )
}
