'use client'

import type { WhiteLabelDomainKind } from '@rerun/analytics'
import { MOTION } from '@rerun/ui/motion'
import { AnimatedSize } from '@rerun/ui/steps'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { PlusIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import type { HostnameReading } from '../input'
import type { ConsoleResult } from '../types'
import { DomainField } from './DomainField'
import { DomainMenu } from './DomainMenu'
import { CheckRow, DomainRecords, ProblemBanner } from './records'
import { setupStatusOf, type SetupDomain } from './setup-domain'
import { StatusText } from './StatusText'

type SetupBlockProps = {
    kind: WhiteLabelDomainKind
    domain: SetupDomain
    checking: boolean
    removeLine: string
    // What the domain changes once it is live.
    onceLive?: string
    held: WriteGuard
    onCheck: () => void
    onRemove: () => void
}

// A domain being set up under the app's: the same moves, in a block of its own.
export function SetupBlock({ kind, domain, checking, removeLine, onceLive, held, onCheck, onRemove }: SetupBlockProps) {
    const { hostname, lastCheckedAt } = domain
    return (
        <motion.div {...MOTION.fade} className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                    <p className="truncate font-mono text-sm" title={hostname}>
                        {hostname}
                    </p>
                    {onceLive && <p className="text-xs text-pretty text-muted-foreground">{onceLive}</p>}
                </div>
                <StatusText compact status={setupStatusOf(domain, checking)} />
                <DomainMenu hostname={hostname} removeLine={removeLine} held={held} onRemove={onRemove} />
            </div>
            <DomainRecords kind={kind} domain={domain} />
            <ProblemBanner domain={domain} checking={checking} />
            <CheckRow checking={checking} lastCheckedAt={lastCheckedAt} held={held} onCheck={onCheck} />
        </motion.div>
    )
}

type AddDomainProps = {
    kind: WhiteLabelDomainKind
    label: string
    placeholder: string
    hint?: string
    refusal: (problem: NonNullable<HostnameReading['problem']>, hostname: string) => string
    held: WriteGuard
    onAdd: (hostname: string) => Promise<ConsoleResult>
}

// A button that opens the domain's field in its place.
export function AddDomain({ label, held, onAdd, ...field }: AddDomainProps) {
    const [adding, setAdding] = useState(false)
    if (!adding)
        return (
            <Button variant="outline" size="sm" onClick={held.guard(() => setAdding(true))} className="self-start">
                <PlusIcon />
                {label}
            </Button>
        )
    const add = async (hostname: string) => {
        const result = await onAdd(hostname)
        if (result.ok) setAdding(false)
        return result
    }
    return (
        <motion.div {...MOTION.fade}>
            <DomainField {...field} held={held} onAdd={add} />
        </motion.div>
    )
}

type ExtraDomainProps = Omit<AddDomainProps, 'label'> &
    Omit<SetupBlockProps, 'domain'> & {
        domain: SetupDomain | null
        // The address its mail or its pages are on today.
        current: string
        shared: string
        own: string
        // Why no domain can be added here at all.
        unavailable?: string
    }

export function ExtraDomain({ domain, current, shared, own, unavailable, checking, removeLine, onceLive, onCheck, onRemove, ...add }: ExtraDomainProps) {
    const t = useTranslations('organization.domains')
    const { kind, held } = add
    const live = domain?.stage === 'live'
    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate font-mono text-sm" title={current}>
                    {current}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">{live ? own : shared}</span>
                {live && <DomainMenu hostname={domain.hostname} removeLine={removeLine} held={held} onRemove={onRemove} />}
            </div>
            <AnimatedSize className="-m-1.5" innerClassName="flex flex-col p-1.5">
                {!domain && (unavailable ? <p className="text-xs text-pretty text-muted-foreground">{unavailable}</p> : <AddDomain {...add} label={t('use')} />)}
                {domain && !live && <SetupBlock kind={kind} domain={domain} checking={checking} removeLine={removeLine} onceLive={onceLive} held={held} onCheck={onCheck} onRemove={onRemove} />}
            </AnimatedSize>
        </div>
    )
}
