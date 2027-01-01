'use client'

import { track } from '@rerun/analytics/client'
import { ORGANIZATION_API_KEY_PREFIX } from '@rerun/contracts'
import { InfoHint } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { GlassStatus, Segmented } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { CopyLine } from '@/components/dialogs/CopyLine'
import { Button } from '@/components/ui/button'
import { useErrorText } from '@/hooks/useErrorText'
import { CopyIcon, KeyIcon } from '@/lib/icons'

import { useHeldBy } from '../frame/WriteGuard'
import { TaskCard } from '../page/ConsolePage'
import { LimitNote } from '../page/LimitNote'
import type { WriteBlock } from '../types'
import { agentCommands, APP_NAMES, CONSOLE_APPS, type ConsoleApp, type SignInApp } from './console-apps'
import { ConsoleAppMark } from './ConsoleAppMark'
import type { CreateApiKey } from './CreateKeyDialog'
import { useSetupPrompt } from './useSetupPrompt'
import { useShownKey, type CreatedKey } from './useShownKey'

export type Connection = { brandName: string; mcpUrl: string; restUrl: string; serverName: string }

type ConnectCardProps = {
    connection: Connection
    keys: readonly { id: string }[]
    adminName: string | null
    block: WriteBlock | null
    onCreateCodeKey: CreateApiKey
    onCreatePromptKey: () => ReturnType<CreateApiKey>
}

// One card, one row of tabs: an AI app signs in by itself, your own code takes a key.
export function ConnectCard({ connection, keys, adminName, block, onCreateCodeKey, onCreatePromptKey }: ConnectCardProps) {
    const t = useTranslations('organization.api.runFrom')
    const [app, setApp] = useState<ConsoleApp>('claude')
    const [codeKey, setCodeKey] = useShownKey(keys)
    const nameOf = (each: ConsoleApp) => (each === 'code' ? t('code') : APP_NAMES[each])
    return (
        <TaskCard title={t('title')} info={<InfoHint about={t('title')}>{t('info')}</InfoHint>} line={t('line')}>
            <div className="min-w-0 space-y-4">
                <Segmented
                    variant="compact"
                    label={t('pick')}
                    value={app}
                    onChange={next => {
                        setApp(next)
                        track('org_api_tab_viewed', { tab: next })
                    }}
                    className="max-w-full flex-wrap"
                    options={CONSOLE_APPS.map(each => ({
                        value: each,
                        label: nameOf(each),
                        content: (
                            <>
                                <ConsoleAppMark app={each} className="size-3.5" />
                                {nameOf(each)}
                            </>
                        ),
                    }))}
                />
                <AnimatedSize>
                    <AnimatePresence initial={false} mode="wait">
                        <motion.div key={app} {...MOTION.fade} className="space-y-3">
                            {app === 'code' ? <CodePanel connection={connection} apiKey={codeKey} block={block} onCreate={onCreateCodeKey} onCreated={setCodeKey} /> : <SignInPanel app={app} connection={connection} />}
                            {app !== 'code' && <AdminsOnly shown={block === 'ownerOnly'} adminName={adminName} />}
                        </motion.div>
                    </AnimatePresence>
                </AnimatedSize>
            </div>
            <PromptLine connection={connection} keys={keys} block={block} onCreateKey={onCreatePromptKey} />
        </TaskCard>
    )
}

function AdminsOnly({ shown, adminName }: { shown: boolean; adminName: string | null }) {
    const t = useTranslations('organization')
    return <LimitNote shown={shown} title={t('api.runFrom.memberTitle')} line={adminName ? t('held.askAdmin', { name: adminName }) : t('held.askAnAdmin')} />
}

const STEPS = ['one', 'two', 'three', 'four'] as const

function SignInPanel({ app, connection: { brandName, mcpUrl, serverName } }: { app: SignInApp; connection: Connection }) {
    const t = useTranslations('organization.api.runFrom')
    const inTerminal = app === 'openclaw' || app === 'hermes'
    const steps = app === 'hermes' ? STEPS.slice(0, 3) : STEPS
    return (
        <>
            {inTerminal ? (
                agentCommands(app, mcpUrl, serverName).map((command, index, commands) => (
                    <div key={command} className="space-y-1.5">
                        {commands.length > 1 && <p className="text-xs text-muted-foreground">{index === 0 ? t('addConsole') : t('signIn')}</p>}
                        <CopyLine value={command} label={t('copyCommand')} onCopied={() => track('org_api_command_copied', { tab: app })} />
                    </div>
                ))
            ) : (
                <CopyLine value={mcpUrl} label={t('copyAddress')} onCopied={() => track('org_api_address_copied', { tab: app })} />
            )}
            <ol className="grid gap-1.5 text-sm text-muted-foreground sm:grid-cols-2">
                {steps.map((step, index) => (
                    <li key={step} className="flex gap-2">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium text-foreground tabular-nums">{index + 1}</span>
                        <span className="min-w-0 text-pretty">{t(`steps.${app}.${step}` as 'steps.claude.four', { brand: brandName })}</span>
                    </li>
                ))}
            </ol>
            {app === 'chatgpt' && <p className="text-xs text-pretty text-muted-foreground">{t('chatgptPlan')}</p>}
        </>
    )
}

type CodePanelProps = { connection: Connection; apiKey: string | null; block: WriteBlock | null; onCreate: CreateApiKey; onCreated: (created: CreatedKey) => void }

// The key it creates is filled in the command, shown this once.
function CodePanel({ connection: { restUrl }, apiKey, block, onCreate, onCreated }: CodePanelProps) {
    const t = useTranslations('organization.api.runFrom')
    const errorText = useErrorText()
    const { guard } = useHeldBy(block)
    const [creating, setCreating] = useState(false)

    const create = async () => {
        setCreating(true)
        const result = await onCreate({ name: t('codeKeyName'), access: 'write', expiresInDays: null })
        setCreating(false)
        if (result.ok) onCreated(result)
        else toast.error(errorText(result))
    }

    return (
        <>
            <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">{t('base')}</p>
                <CopyLine value={restUrl} label={t('copyBase')} onCopied={() => track('org_api_address_copied', { tab: 'code' })} />
            </div>
            <div className="space-y-1.5">
                <p className="text-xs text-muted-foreground">{t('firstRequest')}</p>
                <CopyLine value={`curl -H "Authorization: Bearer ${apiKey ?? `${ORGANIZATION_API_KEY_PREFIX}...`}" ${restUrl}/organization`} label={t('copyCurl')} onCopied={() => track('org_api_command_copied', { tab: 'code' })} />
            </div>
            <AnimatePresence initial={false} mode="wait">
                {apiKey ? (
                    <motion.p key="filled" {...MOTION.fade} role="status" className="text-xs text-pretty text-warning">
                        {t('keyFilled')}
                    </motion.p>
                ) : (
                    <motion.div key="needs" {...MOTION.fade} className="flex flex-wrap items-center gap-x-3 gap-y-2">
                        <span className="text-xs text-pretty text-muted-foreground">{t('needsKey')}</span>
                        <Button variant="outline" size="sm" loading={creating} onClick={guard(() => void create())}>
                            <KeyIcon />
                            {t('createKey')}
                        </Button>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    )
}

function PromptLine({ connection, keys, block, onCreateKey }: { connection: Connection; keys: ConnectCardProps['keys']; block: WriteBlock | null; onCreateKey: ConnectCardProps['onCreatePromptKey'] }) {
    const t = useTranslations('organization.api.runFrom')
    const setup = useSetupPrompt({ ...connection, keys, onCreateKey })
    const { guard } = useHeldBy(block)
    const copy = async () => {
        if (await setup.copy()) track('org_api_prompt_copied', {})
    }
    return (
        <div className="space-y-2 border-t border-border/60 pt-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-pretty text-muted-foreground">{t('prompt')}</p>
                <Button variant="outline" size="sm" className="shrink-0" loading={setup.copying} onClick={guard(() => void copy())}>
                    {setup.copied ? <GlassStatus size="xs" animated /> : <CopyIcon />}
                    {setup.copied ? t('promptCopied') : t('copyPrompt')}
                </Button>
            </div>
            {setup.error && (
                <p role="alert" className="text-xs text-destructive">
                    {setup.error}
                </p>
            )}
        </div>
    )
}
