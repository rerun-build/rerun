'use client'

import { formatList, formatNumber } from '@rerun/i18n/format'
import { InfoHint } from '@rerun/ui/forms'
import { CoworkerFace } from '@rerun/ui/inbox'
import { BuddyLooksProvider, type BuddyLook } from '@rerun/ui/iso-grid'
import { MOTION } from '@rerun/ui/motion'
import { GlowButton } from '@rerun/ui/primitives'
import { motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useMemo, type SyntheticEvent } from 'react'

import { Button } from '@/components/ui/button'
import { CONSOLE_NEW_WORKSPACE } from '@/ee/lib/organizations/console-routes'
import { cn } from '@/lib/utils'

import { FirstClientLink } from '../credit/CreditTasks'
import type { WriteGuard } from '../frame/WriteGuard'
import { clientBandStyle } from '../page/ClientBand'
import { TaskCard, WHITE_CARD } from '../page/ConsolePage'
import { SquareLogo } from '../SquareLogo'
import type { ConsoleWorkspace } from '../types'
import type { FirstStep } from './standing'

const NAMES_SHOWN = 4
const FACES_SHOWN = 3
const GHOSTS = ['front-desk', 'recall', 'reviews']

type FirstTemplateProps = {
    step: FirstStep
    trial: boolean
    held: WriteGuard
    opening: boolean
    onSave: (client: ConsoleWorkspace) => void
    onOpenClient: (client: ConsoleWorkspace) => void
}

export function FirstTemplate({ step, onSave, ...build }: FirstTemplateProps) {
    if (step.kind === 'save') return <SaveCard client={step.client} onSave={build.held.guard(() => onSave(step.client))} />
    return <BuildCard client={step.client} {...build} />
}

function TemplatesInfo() {
    const t = useTranslations('organization.templates')
    return <InfoHint about={t('title')}>{t('info')}</InfoHint>
}

// Nobody to capture yet: how a template comes to be, beside a faint one.
function BuildCard({ client, trial, held, opening, onOpenClient }: Omit<FirstTemplateProps, 'step' | 'onSave'> & { client: ConsoleWorkspace | null }) {
    const t = useTranslations('organization.templates.first')
    const locale = useLocale()
    const inTrial = { trial: String(trial) }
    const steps = [
        { title: client ? t('steps.hire', { name: client.name }) : t('steps.create', inTrial), how: t('steps.hireHow') },
        { title: t('steps.save'), how: t('steps.saveHow') },
        { title: t('steps.install'), how: t('steps.installHow') },
    ]
    return (
        <TaskCard title={t('buildTitle')} info={<TemplatesInfo />} line={client ? t('hireLine', { name: client.name }) : t('createLine', inTrial)} side={<GhostTemplate />} sideClassName="h-auto items-center justify-center py-8 sm:h-auto">
            <ol className="flex flex-col">
                {steps.map(({ title, how }, index) => (
                    <li key={title} className="group/step flex gap-3">
                        <span className="flex flex-col items-center">
                            <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-medium tabular-nums', index === 0 ? 'bg-foreground text-background' : 'bg-muted text-muted-foreground')}>{formatNumber(index + 1, locale)}</span>
                            <span className="w-px flex-1 bg-border group-last/step:hidden" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5 pb-5 group-last/step:pb-0">
                            <span className={cn('text-sm break-words', index === 0 ? 'font-medium' : 'text-muted-foreground')}>{title}</span>
                            <span className="text-xs text-pretty text-muted-foreground">{how}</span>
                        </span>
                    </li>
                ))}
            </ol>
            {client ? (
                <Button loading={opening} onClick={held.guard(() => onOpenClient(client))} className="max-w-full self-start">
                    <span className="truncate">{t('open', { name: client.name })}</span>
                </Button>
            ) : (
                <FirstClientLink held={held}>{t('createClient', inTrial)}</FirstClientLink>
            )}
        </TaskCard>
    )
}

function GhostTemplate() {
    const t = useTranslations('organization.templates')
    return (
        <div aria-hidden className={cn(WHITE_CARD, 'w-full max-w-64 overflow-hidden')}>
            <div className="flex h-28 items-end justify-center -space-x-2 bg-muted/60 pt-4 opacity-70">
                {GHOSTS.map(id => (
                    <span key={id} className="translate-y-1">
                        <CoworkerFace agentId={id} size={48} />
                    </span>
                ))}
            </div>
            <div className="space-y-1 p-3">
                <span className="block text-sm font-medium">{t('first.ghost')}</span>
                <span className="block text-xs text-muted-foreground">{t('coworkers', { count: GHOSTS.length })}</span>
            </div>
        </div>
    )
}

// A client has its coworkers: they become the first template.
function SaveCard({ client, onSave }: { client: ConsoleWorkspace; onSave: (event: SyntheticEvent) => void }) {
    const t = useTranslations('organization.templates')
    const locale = useLocale()
    const named = client.coworkers.slice(0, NAMES_SHOWN).map(({ name }) => name)
    const more = client.coworkerCount - named.length
    const line = more > 0 ? t('first.saveLineMore', { names: named.join(', '), count: more }) : t('first.saveLine', { names: formatList(named, locale) })
    return (
        <TaskCard title={t('first.saveTitle', { name: client.name })} info={<TemplatesInfo />} line={line} side={<ClientTeam client={client} />}>
            <div className="flex flex-col items-start gap-3">
                <GlowButton onClick={onSave}>{t('first.save')}</GlowButton>
                <p className="text-xs text-pretty text-muted-foreground">{t('first.secrets')}</p>
            </div>
        </TaskCard>
    )
}

function ClientTeam({ client }: { client: ConsoleWorkspace }) {
    const t = useTranslations('organization.templates')
    const { name, iconUrl, coworkers, coworkerCount } = client
    const looks = useMemo(() => new Map<string, BuddyLook>(coworkers.flatMap(({ id, look }) => (look ? [[id, look] as const] : []))), [coworkers])
    return (
        <div className="flex size-full flex-col overflow-hidden rounded-xl bg-background ring-1 ring-border">
            <div aria-hidden className="flex min-h-0 flex-1 items-end justify-center -space-x-4 overflow-hidden pt-6" style={clientBandStyle(client)}>
                <BuddyLooksProvider looks={looks}>
                    {coworkers.slice(0, FACES_SHOWN).map(({ id }) => (
                        <span key={id} className="translate-y-3">
                            <CoworkerFace agentId={id} size={96} alive />
                        </span>
                    ))}
                </BuddyLooksProvider>
            </div>
            <span className="flex items-center gap-2 border-t border-border px-3 py-2 text-xs text-muted-foreground">
                <SquareLogo name={name} iconUrl={iconUrl} className="size-4 rounded" />
                <span className="truncate">{t('first.from', { name })}</span>
                <span className="ms-auto shrink-0 tabular-nums">{t('coworkers', { count: coworkerCount })}</span>
            </span>
        </div>
    )
}

// What a template saved during the trial waits for: more clients, which come with the plan.
export function SavedNote({ name }: { name: string }) {
    const t = useTranslations('organization.templates.savedNote')
    return (
        <motion.section {...MOTION.rise} role="status" className="flex flex-col gap-3 rounded-xl bg-muted/60 px-4 py-3.5 sm:flex-row sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-sm font-medium break-words">{t('title', { name })}</p>
                <p className="text-xs text-pretty text-muted-foreground">{t('line')}</p>
            </div>
            <Button asChild variant="outline" size="sm" className="shrink-0 self-start sm:self-auto">
                <Link href={CONSOLE_NEW_WORKSPACE}>{t('action')}</Link>
            </Button>
        </motion.section>
    )
}
