'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { GlassStatus } from '@rerun/ui/primitives'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { PanelList, PanelScroller } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import type { AppConnectionView, AppsOverview } from '@/lib/apps/types'
import { ArrowRightIcon, ExternalLinkIcon, ImageIcon, MicIcon, UsersIcon } from '@/lib/icons'
import { PaidAppCapabilities, PaidAppHero } from './PaidAppHero'
import { PaidAppIntroFooter, StepHero, type AccountLook } from './PaidAppViews'

const TELEGRAM_ICON = '/services/telegram.svg'
const BOTFATHER = 'https://t.me/BotFather'

export type TelegramCoworker = { id: string; name: string }

function TelegramLogo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' | 'xl' }) {
    return <Icon size={size} src={TELEGRAM_ICON} />
}

const CAPABILITIES = [
    { icon: MicIcon, key: 'voice' },
    { icon: UsersIcon, key: 'where' },
    { icon: ImageIcon, key: 'files' },
] as const

type IntroProps = { overview: AppsOverview; pending: string | null; onConnectStart: () => void; onAddSlot: () => void; onRemoveSlot: () => void }

// The first time: what Telegram brings, under the hero every paid app shares, and what a bot costs.
export function TelegramIntroScreen({ overview, pending, onConnectStart, onAddSlot, onRemoveSlot }: IntroProps) {
    const t = useTranslations('dialogs.telegram.intro')
    return (
        <>
            <PanelScroller>
                <PaidAppHero slug="telegram" icon={<TelegramLogo size="lg" />} pitch={t('pitch')} />
                <PaidAppCapabilities items={CAPABILITIES.map(({ icon, key }) => ({ key, icon, title: t(`${key}.title`), text: t(`${key}.text`) }))} />
            </PanelScroller>
            <PaidAppIntroFooter overview={overview} pending={pending} connectLabel={t('start')} onConnectStart={onConnectStart} onAddSlot={onAddSlot} onRemoveSlot={onRemoveSlot} />
        </>
    )
}

const botUsername = (connection: Pick<AppConnectionView, 'label'>) => connection.label?.replace(/^@/, '') ?? ''

// A row of the list is a coworker under its bot: its buddy, its name, where its bot is.
export function useTelegramAccountLook(): (connection: AppConnectionView) => AccountLook {
    const t = useTranslations('apps.accounts')
    return connection => {
        const agent = connection.agents[0]
        const username = botUsername(connection)
        const tokenDead = connection.status === 'needs_reconnect' && connection.pauseReason !== 'workspace_paused'
        return {
            leading: agent ? <AgentBuddy agentId={agent.id} size={32} animated={false} facing="right" /> : undefined,
            title: agent?.name,
            description: connection.status === 'connected' ? t('summary.telegramIn', { username, count: connection.chats ?? 0 }) : tokenDead ? t('summary.telegramTokenDead') : undefined,
            actions: connection.status === 'connected' && username && (
                <Button asChild size="icon-sm" variant="ghost" className="text-muted-foreground">
                    <a href={`https://t.me/${username}`} target="_blank" rel="noreferrer" aria-label={t('openBot', { username })}>
                        <ExternalLinkIcon />
                    </a>
                </Button>
            ),
        }
    }
}

// The coworkers not on Telegram yet: one click picks the one to give a bot.
export function TelegramPickScreen({ coworkers, onPick }: { coworkers: TelegramCoworker[]; onPick: (coworker: TelegramCoworker) => void }) {
    const t = useTranslations('dialogs.telegram.pick')
    return (
        <PanelScroller className="p-4">
            {coworkers.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">{t('empty')}</p>
            ) : (
                <PanelList>
                    {coworkers.map(coworker => (
                        <PanelRow
                            key={coworker.id}
                            onClick={() => onPick(coworker)}
                            leading={<AgentBuddy agentId={coworker.id} size={32} animated={false} facing="right" />}
                            title={coworker.name}
                            actions={<ArrowRightIcon className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />}
                        />
                    ))}
                </PanelList>
            )}
        </PanelScroller>
    )
}

// A bot is made by the person in Telegram, with @BotFather: Rerun only needs the token it gives.
export function TelegramTokenScreen({ coworkerName, pending, error, onSubmit }: { coworkerName: string; pending: boolean; error: string | null; onSubmit: (token: string) => void }) {
    const t = useTranslations('dialogs.telegram.token')
    const [pasted, setPasted] = useState('')
    const submit = (event: FormEvent) => {
        event.preventDefault()
        if (pasted.trim()) onSubmit(pasted.trim())
    }
    return (
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <PanelScroller className="space-y-5 p-4">
                <ol className="space-y-3 text-sm">
                    <Step index={1}>
                        <span className="block">{t('stepOpen')}</span>
                        <Button asChild size="sm" variant="outline" className="mt-1.5">
                            <a href={BOTFATHER} target="_blank" rel="noreferrer">
                                @BotFather
                                <ExternalLinkIcon />
                            </a>
                        </Button>
                    </Step>
                    <Step index={2}>{t('stepCreate', { name: coworkerName })}</Step>
                    <Step index={3}>{t('stepPaste')}</Step>
                </ol>
                <Field label={t('label')} htmlFor="telegram-bot-token" helperText={t('helper')}>
                    <Input id="telegram-bot-token" value={pasted} onChange={event => setPasted(event.target.value)} autoComplete="off" spellCheck={false} className="font-mono text-xs" placeholder="123456789:AAH…" aria-invalid={!!error} />
                </Field>
                {error && <p className="text-xs text-destructive">{error}</p>}
            </PanelScroller>
            <footer className="flex justify-end border-t px-4 py-3">
                <Button type="submit" loading={pending} disabled={!pasted.trim()} className="max-sm:w-full">
                    {t('save')}
                </Button>
            </footer>
        </form>
    )
}

function Step({ index, children }: { index: number; children: ReactNode }) {
    return (
        <li className="flex gap-3">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums">{index}</span>
            <span className="min-w-0">{children}</span>
        </li>
    )
}

// The bot is live: the person writes to it now, or brings it into a group.
export function TelegramReadyScreen({ agentId, name, username, onDone }: { agentId: string; name: string; username: string; onDone: () => void }) {
    const t = useTranslations('dialogs.telegram.ready')
    return (
        <>
            <PanelScroller className="flex flex-col justify-center px-5 pb-6">
                <StepHero
                    visual={
                        <span className="relative mb-5">
                            <AgentBuddy agentId={agentId} size={72} animated={false} />
                            <GlassStatus size="md" animated className="absolute -end-1 -bottom-1" />
                        </span>
                    }
                    title={t('title', { name })}
                >
                    {t('body', { username })}
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                        <Button asChild className="max-sm:w-full">
                            <a href={`https://t.me/${username}`} target="_blank" rel="noreferrer">
                                {t('open')}
                                <ExternalLinkIcon />
                            </a>
                        </Button>
                        <Button asChild variant="outline" className="max-sm:w-full">
                            <a href={`https://t.me/${username}?startgroup=rerun`} target="_blank" rel="noreferrer">
                                {t('addToGroup')}
                            </a>
                        </Button>
                    </div>
                </StepHero>
            </PanelScroller>
            <footer className="flex justify-end border-t px-4 py-3">
                <Button variant="ghost" onClick={onDone} className="max-sm:w-full">
                    {t('done')}
                </Button>
            </footer>
        </>
    )
}
