'use client'

import { AccountAvatar } from '@/components/apps/PaidAppViews'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { MarkdownTextarea } from '@/components/ui/markdown-textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { MonitorIcon, TriangleAlertIcon, UsersIcon } from '@/lib/icons'
import type { MessagesChat } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import type { MessagesMac } from './messages-trigger'

export function ChatAvatar({ chat }: { chat: Pick<MessagesChat, 'name' | 'group'> }) {
    if (!chat.group) return <AccountAvatar name={chat.name} />
    return (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full border bg-muted/60 text-muted-foreground">
            <UsersIcon className="size-4" />
        </span>
    )
}

// With one Mac there is nothing to pick.
export function MacField({ macs, value, onChange, disabled }: { macs: Pick<MessagesMac, 'id' | 'name'>[]; value: string; onChange: (macId: string) => void; disabled?: boolean }) {
    const t = useTranslations('agent.messagesTrigger')
    if (macs.length < 2) return null
    return (
        <Field label={t('mac')}>
            <Select value={value} onValueChange={onChange} disabled={disabled}>
                <SelectTrigger size="sm" className="w-full text-sm">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {macs.map(mac => (
                        <SelectItem key={mac.id} value={mac.id}>
                            {mac.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Field>
    )
}

// Why the conversations of a Mac cannot be read now.
export function MacNotice({ mac }: { mac: MessagesMac }) {
    const t = useTranslations('agent.messagesTrigger')
    if (mac.status === 'ready' || mac.status === 'loading' || mac.status === 'failed') return null
    return (
        <Alert variant="warning">
            <TriangleAlertIcon />
            <AlertTitle>{t(`${mac.status}Title`, { mac: mac.name })}</AlertTitle>
            <AlertDescription>{t(`${mac.status}Hint`)}</AlertDescription>
        </Alert>
    )
}

export function NoMac({ onLink }: { onLink: () => void }) {
    const t = useTranslations('agent.messagesTrigger')
    return (
        <EmptyState
            icon={MonitorIcon}
            title={t('noMacTitle')}
            description={t('noMacHint')}
            action={
                <Button size="sm" variant="outline" onClick={onLink}>
                    {t('linkMac')}
                </Button>
            }
        />
    )
}

export function PromptField({ value, onChange, disabled }: { value: string; onChange: (prompt: string) => void; disabled?: boolean }) {
    const t = useTranslations('agent.messagesTrigger')
    return <MarkdownTextarea label={t('prompt')} hideRequired dialogTitle={t('prompt')} value={value} onChange={onChange} disabled={disabled} placeholder={t('promptPlaceholder')} className="min-h-24 text-sm" />
}
