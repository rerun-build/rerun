'use client'

import { Checkbox } from '@/components/ui/checkbox'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { SearchIcon } from '@/lib/icons'
import type { MacMessagesChat } from '@rerun/contracts'
import { formatContact } from '@rerun/i18n/format'
import { PanelRadioGroup, ScrollFade } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { withChat, type MessagesMac, type MessagesTriggerDraft } from './messages-trigger'
import { ChatAvatar, MacField, MacNotice, PromptField } from './MessagesTriggerParts'

type Props = { macs: Pick<MessagesMac, 'id' | 'name'>[]; mac: MessagesMac; chats: MacMessagesChat[]; draft: MessagesTriggerDraft; onChange: (draft: MessagesTriggerDraft) => void; disabled?: boolean }

// Any message or chosen conversations, the list unfolding under the choice.
export function MessagesTriggerList({ macs, mac, chats, draft, onChange, disabled }: Props) {
    const t = useTranslations('agent.messagesTrigger')
    const locale = useLocale()
    const [search, setSearch] = useState('')
    const found = chats.filter(chat => `${chat.name} ${chat.handle ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))
    const loading = mac.status === 'loading' && chats.length === 0
    const listable = loading || mac.status === 'ready' || chats.length > 0
    return (
        <>
            <MacField macs={macs} value={mac.id} disabled={disabled} onChange={macId => onChange({ ...draft, macId, chats: null })} />
            <MacNotice mac={mac} />
            <PanelRadioGroup label={t('wakesOn')}>
                <PanelRow title={t('any')} checked={draft.chats === null} disabled={disabled} onClick={() => onChange({ ...draft, chats: null })} />
                <PanelRow title={t('chosen')} checked={draft.chats !== null} disabled={disabled || !listable} onClick={() => onChange({ ...draft, chats: draft.chats ?? [] })} />
            </PanelRadioGroup>
            <AnimatedSize>
                {draft.chats !== null && listable && (
                    <div className="space-y-2 pb-1">
                        <InputGroup>
                            <InputGroupAddon>
                                <SearchIcon />
                            </InputGroupAddon>
                            <InputGroupInput value={search} onChange={event => setSearch(event.target.value)} placeholder={t('search')} aria-label={t('search')} />
                        </InputGroup>
                        <ScrollFade className="max-h-64 rounded-xl">
                            {loading && <SkeletonPanelRows rows={4} leading className="p-0" />}
                            <PanelList>
                                {found.map(chat => (
                                    <PanelRow key={chat.id} leading={<ChatAvatar chat={chat} />} title={formatContact(chat.name, locale)} description={chat.handle && formatContact(chat.handle, locale)} disabled={disabled} onClick={() => onChange({ ...draft, chats: withChat(draft.chats, chat.id) })} actions={<Checkbox size="sm" checked={draft.chats?.includes(chat.id)} disabled={disabled} aria-label={chat.name} className="pointer-events-none" tabIndex={-1} />} />
                                ))}
                            </PanelList>
                            {!loading && found.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">{t('noMatch')}</p>}
                        </ScrollFade>
                    </div>
                )}
            </AnimatedSize>
            <PromptField value={draft.prompt} disabled={disabled} onChange={prompt => onChange({ ...draft, prompt })} />
        </>
    )
}
