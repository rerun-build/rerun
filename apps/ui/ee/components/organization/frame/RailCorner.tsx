'use client'

import { track } from '@rerun/analytics/client'
import { useClientValue } from '@rerun/ui/primitives'
import { AnimatePresence } from 'motion/react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { WhatsNewCornerCard } from '@/components/changelog/WhatsNewCorner'
import { Button } from '@/components/ui/button'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { cornerCardSnoozeUntil } from '@/lib/corner-card-snooze'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { cornerEntries, useChangelogStore } from '@/stores/changelog.store'

import { RailCard } from './RailCard'

const SNOOZE_KEY = 'rerun:console-ai-card-until'

function snoozed(): boolean {
    try {
        return (localStorage.getItem(SNOOZE_KEY) ?? '') > new Date().toISOString()
    } catch {
        return false
    }
}

// One card at a time at the foot of the rail: what is new, else the AI app the console can be run from. `connects`:
// connecting one creates a key, which is an Admin's alone.
export function RailCorner({ connects }: { connects: boolean }) {
    const t = useTranslations('organization.menus')
    const entries = useChangelogStore(state => state.entries)
    const open = useChangelogStore(state => state.open)
    const [closed, setClosed] = useState(false)
    const hidden = useClientValue(snoozed, true)
    if (cornerEntries({ entries, open }).length > 0) return <WhatsNewCornerCard className="mb-2 w-full" />
    const close = () => {
        setClosed(true)
        track('console_ai_card_closed', {})
        try {
            localStorage.setItem(SNOOZE_KEY, cornerCardSnoozeUntil(new Date()))
        } catch {}
    }
    return (
        <AnimatePresence initial={false}>
            {connects && !hidden && !closed && (
                <RailCard
                    key="ai-app"
                    marks={(['claude', 'openai'] as const).map(provider => (
                        <ProviderIcon key={provider} provider={provider} className="size-4" />
                    ))}
                    title={t('connectTitle')}
                    line={t('connectLine')}
                    closeLabel={t('hide')}
                    onClose={close}
                    action={
                        <Button variant="outline" size="sm" className="w-full" asChild>
                            <Link href={CONSOLE_SECTIONS.api!} onClick={() => track('console_ai_card_clicked', {})}>
                                {t('connect')}
                            </Link>
                        </Button>
                    }
                />
            )}
        </AnimatePresence>
    )
}
