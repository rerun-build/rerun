'use client'

import { useDialogPortalContainer } from '@rerun/ui/forms'
import { CoworkerFace } from '@rerun/ui/inbox'
import { messageDayLabel, messageTime } from '@rerun/i18n/format'
import { useState, type ComponentType, type KeyboardEvent, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { PanelSection } from '@/components/ui/panel-list'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ChevronDownIcon, EyeIcon, EyeOffIcon, FileTextIcon, ImageIcon, MicIcon, PaperclipIcon, PlusIcon, TypeIcon, UsersIcon, XIcon, ZapIcon } from '@/lib/icons'
import { MAX_KEYWORD_LENGTH, MESSAGE_TYPES, OPEN_ACCESS, readsChat, type WhatsappChatAccess, type WhatsappMessageType } from '@/lib/apps/whatsapp/chat-access'
import type { WhatsappChat, WhatsappMessage } from '@/lib/apps/whatsapp/inbox'
import { PANEL_CARD, PANEL_ROW_HOVER, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { cn } from '@/lib/utils'
import type { RoutingCoworker, SenderRoutingView } from '@/app/api/_services/sender-routes.service'
import { AccountAvatar } from './PaidAppViews'
import type { CoworkerReach } from './WhatsappRoutingScreen'

export type WhatsappAccessProps = {
    coworker: Pick<RoutingCoworker, 'address'>
    // null while the chats of the number load.
    chats: WhatsappChat[] | null
    access: WhatsappChatAccess
    onChange: (access: WhatsappChatAccess) => void
}

export function chatAccessOf(view: SenderRoutingView | null | undefined, agentId: string): WhatsappChatAccess {
    return view?.access[agentId] ?? OPEN_ACCESS
}

export function reachOf(access: WhatsappChatAccess, chats: WhatsappChat[] | null): CoworkerReach | null {
    if (!chats) return null
    return { seen: chats.filter(chat => readsChat(access, chat.id)).length, total: chats.length, readOnly: access.readOnly }
}

const TYPE_ICONS: Record<WhatsappMessageType, ComponentType<{ className?: string }>> = { text: TypeIcon, voice: MicIcon, document: FileTextIcon, image: ImageIcon }

function toggled<T>(list: T[], item: T): T[] {
    return list.includes(item) ? list.filter(current => current !== item) : [...list, item]
}

// From every chat, a click hides one and leaves the others open, new ones included; after « Hide
// all », a click gives one, and only those reach the coworker.
function withChat(access: WhatsappChatAccess, chatId: string): WhatsappChatAccess {
    return access.chats === null ? { ...access, hidden: toggled(access.hidden, chatId) } : { ...access, chats: toggled(access.chats, chatId) }
}

function AllChatsToggle({ access, onChange }: { access: WhatsappChatAccess; onChange: (access: WhatsappChatAccess) => void }) {
    const t = useTranslations('dialogs.whatsappPro.access')
    const everyChat = access.chats === null
    const label = everyChat ? t('hideAll') : t('showAll')
    const Icon = everyChat ? EyeOffIcon : EyeIcon
    return (
        <TooltipProvider>
            <Tooltip>
                <TooltipTrigger asChild>
                    <Button size="icon-sm" variant="ghost" className="text-muted-foreground" aria-label={label} onClick={() => onChange({ ...access, chats: everyChat ? [] : null, hidden: [] })}>
                        <Icon />
                    </Button>
                </TooltipTrigger>
                <TooltipContent>{label}</TooltipContent>
            </Tooltip>
        </TooltipProvider>
    )
}

// WhatsApp's own way: the time for today, the day before that.
function chatTime(iso: string, locale: string): string {
    const date = new Date(iso)
    return date.toDateString() === new Date().toDateString() ? messageTime(iso, locale) : messageDayLabel(iso, locale)
}

function ChatAvatar({ chat }: { chat: WhatsappChat }) {
    if (chat.kind === 'contact') return <AccountAvatar name={chat.name} />
    return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted/60 text-muted-foreground">
            <UsersIcon className="size-4" />
        </span>
    )
}

function MessagePreview({ message, className }: { message: WhatsappMessage; className?: string }) {
    if (message.masked)
        return (
            <span aria-hidden className={cn('flex min-w-0 items-center', className)}>
                <span className="h-2 w-2/3 rounded-full bg-muted-foreground/40" />
            </span>
        )
    const Icon = message.type ? TYPE_ICONS[message.type] : PaperclipIcon
    return (
        <span className={cn('flex min-w-0 items-center gap-1 text-xs text-muted-foreground', className)}>
            {message.type !== 'text' && <Icon className="size-3.5 shrink-0" />}
            <span className="truncate">
                {message.author && <span className="text-foreground/80">{message.author}: </span>}
                {message.text}
            </span>
        </span>
    )
}

function KeywordPills({ keywords, onChange }: { keywords: string[]; onChange: (keywords: string[]) => void }) {
    const t = useTranslations('dialogs.whatsappPro.access')
    const [editing, setEditing] = useState(false)
    const [draft, setDraft] = useState('')
    const commit = () => {
        const word = draft.trim()
        if (word && !keywords.includes(word)) onChange([...keywords, word])
        setDraft('')
    }
    const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'Enter') {
            event.preventDefault()
            commit()
        }
        if (event.key === 'Escape') setEditing(false)
    }
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            {keywords.map(word => (
                <span key={word} className="flex h-7 items-center gap-1 rounded-full border bg-muted/30 ps-3 pe-1.5 text-xs">
                    {word}
                    <button type="button" aria-label={t('removeKeyword', { word })} onClick={() => onChange(keywords.filter(current => current !== word))} className="rounded-full p-0.5 text-muted-foreground hover:text-foreground">
                        <XIcon className="size-3" />
                    </button>
                </span>
            ))}
            {editing ? (
                <Input
                    autoFocus
                    value={draft}
                    maxLength={MAX_KEYWORD_LENGTH}
                    placeholder={t('keyword')}
                    onChange={event => setDraft(event.target.value)}
                    onKeyDown={onKey}
                    onBlur={() => {
                        commit()
                        setEditing(false)
                    }}
                    className="h-7 w-32 rounded-full px-3 text-xs"
                />
            ) : (
                <button type="button" onClick={() => setEditing(true)} className="flex h-7 items-center gap-1 rounded-full border border-dashed px-3 text-xs text-muted-foreground transition-colors hover:border-muted-foreground hover:text-foreground">
                    <PlusIcon className="size-3" />
                    {t('keyword')}
                </button>
            )}
        </div>
    )
}

function TypeToggles({ types, onChange }: { types: WhatsappMessageType[]; onChange: (types: WhatsappMessageType[]) => void }) {
    const t = useTranslations('dialogs.whatsappPro.access')
    return (
        <div className="flex flex-wrap gap-1.5">
            {MESSAGE_TYPES.map(type => {
                const Icon = TYPE_ICONS[type]
                const on = types.includes(type)
                return (
                    <button
                        key={type}
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange(toggled(types, type))}
                        className={cn('flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs transition-colors hover:bg-accent/40', on ? 'border-muted-foreground text-foreground' : 'text-muted-foreground')}
                    >
                        <Icon className="size-3.5" />
                        {t(`type.${type}`)}
                    </button>
                )
            })}
        </div>
    )
}

function FilterPill({ icon: Icon, children, content, container, active }: { icon: ComponentType<{ className?: string }>; children: ReactNode; content: ReactNode; container: HTMLElement | null; active: boolean }) {
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button type="button" className={cn('flex h-7 max-w-full items-center gap-1.5 rounded-full border px-3 text-xs transition-colors hover:bg-accent/40 aria-expanded:bg-accent/40', active ? 'border-muted-foreground text-foreground' : 'text-muted-foreground')}>
                    <Icon className="size-3.5 shrink-0" />
                    <span className="truncate">{children}</span>
                    <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
                </button>
            </PopoverTrigger>
            <PopoverContent container={container} align="start" className="w-72">
                {content}
            </PopoverContent>
        </Popover>
    )
}

function WakeFilters({ access, onChange, container }: { access: WhatsappChatAccess; onChange: (access: WhatsappChatAccess) => void; container: HTMLElement | null }) {
    const t = useTranslations('dialogs.whatsappPro.access')
    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <FilterPill icon={ZapIcon} active={access.keywords.length > 0} container={container} content={<KeywordPills keywords={access.keywords} onChange={keywords => onChange({ ...access, keywords })} />}>
                {access.keywords.length ? access.keywords.join(', ') : t('anyWord')}
            </FilterPill>
            <FilterPill icon={TypeIcon} active={access.types.length > 0} container={container} content={<TypeToggles types={access.types} onChange={types => onChange({ ...access, types })} />}>
                {access.types.length ? access.types.map(type => t(`type.${type}`)).join(', ') : t('anyType')}
            </FilterPill>
        </div>
    )
}

function ChatListSkeleton() {
    return (
        <div className={cn('overflow-hidden', PANEL_CARD)} aria-hidden>
            {Array.from({ length: 5 }, (_, index) => (
                <div key={index} className="group/row flex items-center gap-3 ps-4">
                    <Skeleton className="size-8 shrink-0 rounded-full" />
                    <span className={cn('flex min-w-0 flex-1 items-center gap-3 py-3 pe-4', PANEL_ROW_SEPARATOR)}>
                        <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                            <Skeleton className="h-3.5 w-1/3" />
                            <Skeleton className="h-3 w-2/3" />
                        </span>
                        <Skeleton className="size-7 shrink-0 rounded-full" />
                    </span>
                </div>
            ))}
        </div>
    )
}

// The number as the coworker sees it: what wakes it, the chat list of WhatsApp with a private chat
// blurred and locked away from it, and whether it may reply.
export function WhatsappAccessMirror({ coworker, chats, access, onChange }: WhatsappAccessProps) {
    const t = useTranslations('dialogs.whatsappPro.access')
    const locale = useLocale()
    const [containerRef, container] = useDialogPortalContainer<HTMLDivElement>()
    const seen = chats?.filter(chat => readsChat(access, chat.id)).length ?? 0

    return (
        <div ref={containerRef} className="space-y-5">
            <PanelSection label={t('wakesOn')} description={t('wakesOnHint')}>
                <WakeFilters access={access} onChange={onChange} container={container} />
            </PanelSection>
            <PanelSection
                label={t('chats')}
                description={t('chatsHint')}
                aside={
                    chats && (
                        <span className="flex items-center gap-1">
                            <span className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums" aria-label={t('seesOf', { count: seen, total: chats.length })}>
                                <CoworkerFace agentId={coworker.address} size={24} mood={seen ? 'idle' : 'asleep'} alive />
                                {seen}/{chats.length}
                            </span>
                            <AllChatsToggle access={access} onChange={onChange} />
                        </span>
                    )
                }
            >
                {!chats ? (
                    <ChatListSkeleton />
                ) : chats.length === 0 ? (
                    <p className={cn('px-4 py-4 text-center text-xs text-muted-foreground', PANEL_CARD)}>{t('noChats')}</p>
                ) : (
                <ul className={cn('max-h-[360px] overflow-y-auto', PANEL_CARD)}>
                    {chats.map(chat => {
                        const reads = readsChat(access, chat.id)
                        const name = chat.name || t('group')
                        return (
                            <li key={chat.id} className="group/row">
                                <button type="button" onClick={() => onChange(withChat(access, chat.id))} aria-pressed={reads} aria-label={reads ? t('hide', { name }) : t('show', { name })} className={cn('flex w-full items-center gap-3 ps-4 text-start', PANEL_ROW_HOVER)}>
                                    <span className={cn('transition-opacity', !reads && 'opacity-40 grayscale')}>
                                        <ChatAvatar chat={chat} />
                                    </span>
                                    <span className={cn('flex min-w-0 flex-1 items-center gap-3 py-3 pe-4', PANEL_ROW_SEPARATOR)}>
                                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                            <span className="flex items-center gap-2">
                                                <span className={cn('truncate text-sm font-medium', !reads && 'text-muted-foreground')}>{name}</span>
                                                {chat.last?.at && <span className="ms-auto shrink-0 text-[11px] text-muted-foreground tabular-nums">{chatTime(chat.last.at, locale)}</span>}
                                            </span>
                                            {chat.last && (
                                                <span className="flex items-center gap-2">
                                                    <MessagePreview message={chat.last} className={cn('flex-1 transition-[filter]', !reads && 'blur-[3px] select-none')} />
                                                    {reads && !!chat.unread && <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-foreground px-1 text-[10px] font-medium text-background tabular-nums">{chat.unread}</span>}
                                                </span>
                                            )}
                                        </span>
                                        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors', reads ? 'text-foreground' : 'border-dashed text-muted-foreground')}>
                                            {reads ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        )
                    })}
                </ul>
                )}
            </PanelSection>
            <PanelSection
                label={t('replies')}
                description={t('repliesHint')}
                aside={<Switch checked={!access.readOnly} onCheckedChange={on => onChange({ ...access, readOnly: !on })} aria-label={t('canReply')} />}
            />
        </div>
    )
}
