'use client'

import { timeAgo } from '@rerun/i18n/format'
import { TextShimmer } from '@rerun/ui'
import { Badge, GlassStatus, IconBadge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import type { VaultEntryView } from '@rerun/contracts'

import { Group } from '@/components/connections/AiProvidersPanel'
import { Button } from '@/components/ui/button'
import { PANEL_CARD, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { VAULT_HEALTH_STAGES, vaultHealthOf, type VaultHealthBlock, type VaultHealthStage, type VaultHealthVerdict, type VaultTestStage } from '@/lib/vault/health'

// `running`: the stage the test under way is checking, null when none runs.
export type VaultHealthRun = { running: VaultTestStage | null; onTest: () => void }

type Entry = Pick<VaultEntryView, 'id' | 'name' | 'kind' | 'slug' | 'status' | 'createdAt' | 'sharedWithAll' | 'agentIds' | 'health' | 'oauth' | 'managed' | 'composio' | 'tokens' | 'canChange' | 'mcpServers'>

// What a test can dial: a server with an address. A secret, an app still to set up and a server the
// machine starts itself have nothing to show here.
export function showsConnectionHealth(entry: Pick<VaultEntryView, 'kind' | 'slug' | 'status' | 'mcpServers'>): boolean {
    if (entry.kind === 'secret' || (entry.status === 'needs_config' && !!entry.slug)) return false
    return entry.mcpServers.some(server => server.url)
}

// The four states a connection climbs. The rung it stops at says why; a test climbs them again.
export function VaultConnectionHealth({ entry, running, onTest }: VaultHealthRun & { entry: Entry }) {
    const t = useTranslations('vault.health')
    return (
        <Group title={t('title')} addMenu={<TestButton entry={entry} running={!!running} onTest={onTest} />}>
            <Ladder entry={entry} verdict={vaultHealthOf(entry)} running={running} />
        </Group>
    )
}

// A test writes what it finds on the entry, so it is for whoever may change the entry.
function TestButton({ entry, running, onTest }: { entry: Entry; running: boolean; onTest: () => void }) {
    const t = useTranslations('vault')
    const reason = entry.canChange ? undefined : entry.sharedWithAll ? t('reasons.adminOnly') : t('reasons.manageBox')
    return (
        <TooltipDisabledReason reason={reason} className="shrink-0">
            <Button size="xs" variant="outline" className="shrink-0" disabled={running || !!reason} onClick={onTest}>
                {running ? <TextShimmer>{t('health.testing')}</TextShimmer> : entry.health?.testedAt ? t('health.testAgain') : t('health.test')}
            </Button>
        </TooltipDisabledReason>
    )
}

// Signed in through a browser rather than with a key. One signed in before the box kept the date shows none.
const signsIn = (entry: Entry) => !!(entry.oauth || entry.managed || entry.composio)

function useAgo() {
    const locale = useLocale()
    return (iso: string) => timeAgo(iso, locale)
}

// What stops the connection, in a sentence: the reason of the test that failed, or what is missing.
function useBlockText(entry: Entry) {
    const t = useTranslations('vault.health')
    const tVault = useTranslations('vault')
    const tTest = useTranslations('services.connectionTest')
    const ago = useAgo()
    return (block: VaultHealthBlock): { title: string; detail?: string } | null => {
        const health = entry.health
        if (block.reason === 'problem') {
            const problem = block.problem ?? 'failed'
            const params = { name: entry.name, host: health?.host ?? '', reason: health?.error ?? '' }
            // The test's sentences speak of a key just typed: an entry signed in through a browser has none.
            if (signsIn(entry) && problem === 'rejected') return { title: t('signIn.rejected.title', params), detail: t('signIn.rejected.detail') }
            if (signsIn(entry) && (problem === 'forbidden' || problem === 'outage')) return { title: tTest(`problem.${problem}.title`, params), detail: t(`signIn.${problem}.detail`, params) }
            return { title: tTest(`problem.${problem}.title`, params), detail: tTest(`problem.${problem}.detail`, params) }
        }
        // The sign-in section above the ladder already asks for it.
        if (block.reason === 'signInRequired') return null
        // An entry signed out before the box kept the date says so without one.
        if (block.reason === 'signedOut') return health?.lostAt ? { title: t('block.signedOut', { when: ago(health.lostAt) }) } : { title: tVault('detail.signedOut', { name: entry.name }) }
        return { title: t(`block.${block.reason}`) }
    }
}

type Tone = 'danger' | 'warning' | 'neutral'

function toneOf(block: VaultHealthBlock): Tone {
    if (block.reason === 'neverTested' || block.reason === 'noCoworker' || block.reason === 'notSetUp' || block.reason === 'signInRequired') return 'neutral'
    if (block.reason === 'noTools' || (block.reason === 'problem' && block.problem === 'outage')) return 'warning'
    return 'danger'
}

// The raw answer of the server, for whoever has to fix it: the sentence above already says it in words.
function RawError({ entry, block }: { entry: Entry; block: VaultHealthBlock }) {
    const t = useTranslations('vault.health')
    const error = entry.health?.error
    if (!error || block.reason !== 'problem' || block.problem === 'failed') return null
    return (
        <p className="font-mono text-[11px] break-all text-muted-foreground">
            {t('rawError')}: {error}
        </p>
    )
}

type RungState = 'passed' | 'failed' | 'warning' | 'running' | 'pending'

function RungBadge({ state }: { state: RungState }) {
    if (state === 'passed') return <GlassStatus tone="success" size="md" />
    if (state === 'failed') return <GlassStatus tone="destructive" size="md" />
    if (state === 'warning') return <GlassStatus tone="warning" size="md" />
    if (state === 'running') return <IconBadge tone="neutral" animated />
    return <IconBadge tone="neutral" glow={false} />
}

function Ladder({ entry, verdict, running }: { entry: Entry; verdict: VaultHealthVerdict; running: VaultTestStage | null }) {
    const t = useTranslations('vault.health')
    const ago = useAgo()
    const blockText = useBlockText(entry)
    const health = entry.health
    const reached = VAULT_HEALTH_STAGES.indexOf(verdict.reached)
    const runningAt = running ? VAULT_HEALTH_STAGES.indexOf(running) : -1
    const coworkers = entry.sharedWithAll ? null : entry.agentIds.length

    const stateOf = (stage: VaultHealthStage, index: number): RungState => {
        if (running) return index < runningAt ? 'passed' : index === runningAt ? 'running' : 'pending'
        if (index <= reached) return 'passed'
        if (verdict.block?.stage !== stage) return 'pending'
        const tone = toneOf(verdict.block)
        return tone === 'danger' ? 'failed' : tone === 'warning' ? 'warning' : 'pending'
    }
    const valueOf = (stage: VaultHealthStage): string => {
        if (stage === 'saved') return ago(entry.createdAt)
        if (stage === 'authorized') return health?.signedInAt ? ago(health.signedInAt) : signsIn(entry) ? '' : t('key')
        if (stage === 'connected') return health?.host ?? ''
        const tools = t('tools', { count: health?.toolCount ?? 0 })
        return coworkers === null ? tools : `${tools} · ${t('coworkers', { count: coworkers })}`
    }

    return (
        <div className={cn('overflow-hidden', PANEL_CARD)}>
            <ul>
                {VAULT_HEALTH_STAGES.map((stage, index) => {
                    const state = stateOf(stage, index)
                    const blocked = !running && verdict.block?.stage === stage ? verdict.block : null
                    const text = blocked ? blockText(blocked) : null
                    const tone = blocked ? toneOf(blocked) : null
                    return (
                        <li key={stage} className={cn('group/row ps-4 text-sm', state === 'pending' && !blocked && 'text-muted-foreground')}>
                            <div className={cn('py-2 pe-3', PANEL_ROW_SEPARATOR)}>
                                <div className="flex min-w-0 items-center gap-2.5">
                                    <RungBadge state={state} />
                                    {state === 'running' && running ? <TextShimmer className="flex-1">{t(`running.${running}`)}</TextShimmer> : <span className="flex-1">{t(`stage.${stage}`)}</span>}
                                    {state === 'passed' && !running && <span className="min-w-0 truncate text-xs text-muted-foreground">{valueOf(stage)}</span>}
                                </div>
                                {blocked && text && (
                                    <div className="mt-0.5 space-y-0.5 ps-7.5">
                                        <p className={cn('text-xs break-words', tone === 'danger' ? 'text-destructive' : tone === 'warning' ? 'text-warning' : 'text-muted-foreground')}>
                                            <span className="font-medium">{text.title}</span> {text.detail && <span className="opacity-80">{text.detail}</span>}
                                        </p>
                                        <RawError entry={entry} block={blocked} />
                                    </div>
                                )}
                            </div>
                        </li>
                    )
                })}
            </ul>
            {health?.testedAt && !running && (
                <p className="border-t border-border/60 px-4 py-1.5 text-xs text-muted-foreground">
                    {t('testedAgo', { when: ago(health.testedAt) })}
                    {health.passedAt && health.passedAt !== health.testedAt && ` · ${t('passedAgo', { when: ago(health.passedAt) })}`}
                </p>
            )}
        </div>
    )
}

const BADGE = {
    operational: { tone: 'green', key: 'health.badge.operational' },
    noCoworker: { tone: 'neutral', key: 'health.badge.connected' },
    noTools: { tone: 'yellow', key: 'health.badge.noTools' },
    neverTested: { tone: 'neutral', key: 'health.badge.notTested' },
    outage: { tone: 'yellow', key: 'health.badge.noAnswer' },
    problem: { tone: 'red', key: 'health.badge.failing' },
    signedOut: { tone: 'orange', key: 'status.needsAuth' },
    signInRequired: { tone: 'orange', key: 'status.signInRequired' },
    notSetUp: { tone: 'neutral', key: 'status.needsConfig' },
} as const satisfies Record<VaultHealthBlock['reason'] | 'operational' | 'outage', { tone: 'green' | 'neutral' | 'yellow' | 'red' | 'orange'; key: string }>

// The state of an entry the box has tested, the one its tile and its header show.
export function VaultHealthBadge({ entry, running }: { entry: Entry; running?: boolean }) {
    const t = useTranslations('vault')
    if (running)
        return (
            <Badge size="xs" tone="neutral" shimmer>
                {t('health.testing')}
            </Badge>
        )
    const { block } = vaultHealthOf(entry)
    const look = !block ? BADGE.operational : block.reason === 'problem' && block.problem === 'outage' ? BADGE.outage : BADGE[block.reason]
    return (
        <Badge size="xs" tone={look.tone} glow={false}>
            {t(look.key)}
        </Badge>
    )
}
