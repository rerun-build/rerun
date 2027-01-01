'use client'

import { track } from '@rerun/analytics/client'
import { ORGANIZATION_API_BASE, ORGANIZATION_MCP_PATH } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { createOrganizationApiKeyAction } from '@/ee/actions/organization.actions'
import { AGENT_SETUP_KEY } from '@/ee/lib/organizations/agent-setup-key'
import { XIcon } from '@/lib/icons'
import { mcpServerName } from '@/lib/mcp/connect'
import { cn } from '@/lib/utils'

import { ConsoleAppMark } from '../api/ConsoleAppMark'
import { useSetupPrompt } from '../api/useSetupPrompt'
import { useConsole } from '../ConsoleProvider'
import { useHeldBy } from '../frame/WriteGuard'
import { WHITE_CARD } from '../page/ConsolePage'
import type { WriteBlock } from '../types'
import { useConsoleChange } from '../useConsoleChange'

const APPS = ['claude', 'chatgpt', 't3code'] as const

// The prompt that has an AI app do the setup. Its key is created on the first copy.
export function useAiSetup(surface: 'banner' | 'card', stepsDone: number) {
    const t = useTranslations('organization.gettingStarted.ai')
    const { brand, origin = '', reload } = useConsole()
    const { submit } = useConsoleChange(reload)
    const appUrl = brand.appUrl ?? origin
    const { copy, copying, error } = useSetupPrompt({
        brandName: brand.name,
        mcpUrl: `${appUrl}${ORGANIZATION_MCP_PATH}`,
        restUrl: `${appUrl}${ORGANIZATION_API_BASE}`,
        serverName: mcpServerName(brand),
        onCreateKey: () => submit(() => createOrganizationApiKeyAction(AGENT_SETUP_KEY, 'agent_setup')),
    })
    const onCopy = async () => {
        if (!(await copy())) return
        toast.success(t('copied'))
        track('white_label_ai_banner_copied', { surface, steps_done: stepsDone })
    }
    return { onCopy, copying, error }
}

type AiSetupOffer = ReturnType<typeof useAiSetup>

export function AiSetupCard({ onCopy, copying, error, block }: AiSetupOffer & { block: WriteBlock | null }) {
    const t = useTranslations('organization.gettingStarted.ai')
    const held = useHeldBy(block)
    return (
        <motion.section {...MOTION.rise} className={cn(WHITE_CARD, 'flex flex-col gap-4 p-4 sm:p-5 lg:flex-row lg:items-center lg:gap-5')}>
            <span aria-hidden className="flex shrink-0 items-center -space-x-2">
                {APPS.map(app => (
                    <span key={app} className="flex size-10 items-center justify-center rounded-full bg-background shadow-sm ring-1 ring-border">
                        <ConsoleAppMark app={app} className="size-5" />
                    </span>
                ))}
            </span>
            <div className="min-w-0 flex-1 space-y-0.5">
                <h2 className="text-base font-semibold tracking-[-0.01em]">{t('title')}</h2>
                <p className="text-sm text-pretty text-muted-foreground">{t('line')}</p>
                {error && (
                    <p role="alert" className="text-sm text-destructive">
                        {error}
                    </p>
                )}
            </div>
            <Button variant="outline" className="h-10 shrink-0 self-start rounded-full px-5 lg:self-auto" loading={copying} onClick={held.guard(() => void onCopy())}>
                {t('copy')}
            </Button>
        </motion.section>
    )
}

// A thin strip over the whole console while the AI app can still help. Closed, it is back on the next visit.
export function AiSetupBanner({ show, stepsDone }: { show: boolean; stepsDone: number }) {
    const t = useTranslations('organization.gettingStarted.ai')
    const { onCopy, copying, error } = useAiSetup('banner', stepsDone)
    const [closed, setClosed] = useState(false)
    return (
        <AnimatePresence initial={false}>
            {show && !closed && (
                <motion.div key="ai-setup" {...MOTION.collapse} className="shrink-0 overflow-hidden">
                    <div className="flex min-h-9 items-center gap-2.5 border-b border-border bg-muted px-3 py-1 text-foreground sm:px-4">
                        <span aria-hidden className="hidden shrink-0 items-center gap-1 sm:flex">
                            {APPS.map(app => (
                                <ConsoleAppMark key={app} app={app} className="size-3.5" />
                            ))}
                        </span>
                        <p role={error ? 'alert' : undefined} className={cn('min-w-0 flex-1 truncate text-xs', error && 'text-destructive')}>
                            {error ?? (
                                <>
                                    <span className="font-medium">{t('title')}</span> <span className="hidden text-muted-foreground lg:inline">{t('line')}</span>
                                </>
                            )}
                        </p>
                        <Button variant="outline" size="xs" className="shrink-0" loading={copying} onClick={() => void onCopy()}>
                            {t('copy')}
                        </Button>
                        <Button variant="ghost" size="icon-xs" aria-label={t('close')} className="shrink-0 text-muted-foreground" onClick={() => setClosed(true)}>
                            <XIcon />
                        </Button>
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
