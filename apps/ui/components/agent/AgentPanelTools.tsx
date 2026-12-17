'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { BrowserAllowedSites } from '@/components/agent/BrowserAllowedSites'
import { type CapabilityPreset, READ_ONLY_NARROWED, capabilityLockedBy, leavesReadOnly, matchingPreset, presetPatch, readOnlyOfferedTo } from '@/components/agent/capability-presets'
import { CapabilityPresetSelect } from '@/components/agent/CapabilityPresetSelect'
import { getAgentDetailAction, listAgentToolsAction, updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { getBrowserSettingsSupportAction, updateBrowserAllowedSitesAction, updateBrowserSettingAction, type BrowserSetting, type BrowserSettingsSupport } from '@/app/api/_actions/browser-sites.actions'
import { applyCapabilityPresetAction, getReadOnlySupportAction } from '@/app/api/_actions/capability-presets.actions'
import { getApproverChoicesAction, setAgentApproverAction, type ApproverChoices } from '@/app/api/_actions/approver.actions'
import { ApproverSetting, type ApproverChoice } from '@/components/agent/ApproverSetting'
import { Icon } from '@/components/ui/icon'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipDisabledReason, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useCanManageAgent } from '@/hooks/useBoxAccess'
import { useBoxManageReason } from '@/hooks/useBoxManageReason'
import { ENGINE_SELF_IMPROVEMENT_KEYS } from '@/lib/engine/constants'
import type { EngineSelfImprovement, EngineToolFamily } from '@/lib/engine/types'
import type { SuccessResult } from '@/lib/i18n/action-error'
import { ActivityIcon, BrainIcon, CalendarClockIcon, CardsIcon, CircleCheckIcon, CoinsIcon, CompassIcon, DatabaseIcon, FolderIcon, GaugeIcon, GlobeIcon, InfoIcon, LayersIcon, Loader2Icon, LockIcon, type LucideIcon, MessageCircleQuestionIcon, MonitorIcon, QuickReplyIcon, TerminalIcon, UserPlus, UsersIcon, WandSparklesIcon, WebhookIcon, WrenchIcon } from '@/lib/icons'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelGrid, PanelListHeader, PanelScroller } from '@/components/ui/panel-list'
import { PANEL_CARD, PANEL_CARD_INTERACTIVE } from '@/components/ui/panel-row'
import { SkeletonCardGrid } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useAgentPresetStore } from '@/stores/agent-preset.store'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@rerun/ui/primitives'
import type { Approver } from '@rerun/contracts'

type SelfImprovementKey = (typeof ENGINE_SELF_IMPROVEMENT_KEYS)[number]

const SELF_IMPROVEMENT_SUBKEYS = ENGINE_SELF_IMPROVEMENT_KEYS.filter((key): key is Exclude<SelfImprovementKey, 'enabled'> => key !== 'enabled')

type AgentPanelToolsProps = {
    agentId: string
}

type CapabilityMeta = {
    icon: LucideIcon
    label: string
    blurb: string
    help: string
}

const CAPABILITY_ICONS = {
    filesystem: FolderIcon,
    shared: FolderIcon,
    shell: TerminalIcon,
    web: GlobeIcon,
    browser: CompassIcon,
    memory: BrainIcon,
    db: DatabaseIcon,
    brain: BrainIcon,
    sharedDb: DatabaseIcon,
    skills: LayersIcon,
    self: WandSparklesIcon,
    schedule: CalendarClockIcon,
    trigger: WebhookIcon,
    callAgent: UsersIcon,
    team: ActivityIcon,
    createAgent: UserPlus,
    aiProviders: GaugeIcon,
    askUser: MessageCircleQuestionIcon,
    requestApproval: CircleCheckIcon,
    cards: CardsIcon,
    quickReplies: QuickReplyIcon,
    computer: MonitorIcon,
    remoteComputers: MonitorIcon,
    paidData: CoinsIcon,
    requestSecret: LockIcon,
} satisfies Record<string, LucideIcon>

type CapabilityFamily = keyof typeof CAPABILITY_ICONS

function useCapabilityMeta(): Record<string, CapabilityMeta> {
    const t = useTranslations('agent.agentPanelTools.capabilities')
    return useMemo(
        () =>
            Object.fromEntries(
                (Object.keys(CAPABILITY_ICONS) as CapabilityFamily[]).map(family => [family, { icon: CAPABILITY_ICONS[family], label: t(`${family}.label`), blurb: t(`${family}.blurb`), help: t(`${family}.help`) }]),
            ),
        [t],
    )
}

type SettingSwitchProps = {
    label: string
    description: string
    checked: boolean
    pending: boolean
    disabled: boolean
    disabledReason?: string
    onCheckedChange: (value: boolean) => void
}

function SettingSwitch({ label, description, checked, pending, disabled, disabledReason, onCheckedChange }: SettingSwitchProps) {
    return (
        <label className="flex items-center gap-2 py-1.5 px-1 rounded-md hover:bg-accent/40 transition-colors cursor-pointer">
            <span className="flex-1 min-w-0">
                <span className="text-sm block truncate">{label}</span>
                <span className="text-xs text-muted-foreground block">{description}</span>
            </span>
            {pending ? (
                <Loader2Icon className="size-3.5 animate-spin text-muted-foreground shrink-0" />
            ) : (
                <TooltipDisabledReason reason={disabledReason} className="shrink-0">
                    <Switch checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} className="shrink-0" />
                </TooltipDisabledReason>
            )}
        </label>
    )
}

const NO_BROWSER_SETTINGS: BrowserSettingsSupport = { allowedSites: false, keepConsentBanners: false, freshSession: false }

function capitalize(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1)
}

function metaFor(family: EngineToolFamily, capabilities: Record<string, CapabilityMeta>): CapabilityMeta {
    return capabilities[family.family] ?? { icon: WrenchIcon, label: capitalize(family.family), blurb: family.description, help: family.description }
}

export function AgentPanelTools({ agentId }: AgentPanelToolsProps) {
    const boxManageReason = useBoxManageReason(agentId)
    const t = useTranslations('agent.agentPanelTools')
    const errorText = useErrorText()
    const capabilities = useCapabilityMeta()
    const [families, setFamilies] = useState<EngineToolFamily[]>([])
    const [selfImprovement, setSelfImprovement] = useState<EngineSelfImprovement | null>(null)
    const [paidDataAlwaysAllow, setPaidDataAlwaysAllow] = useState(false)
    const [allowedSites, setAllowedSites] = useState<string[]>([])
    const [keepConsentBanners, setKeepConsentBanners] = useState(false)
    const [freshSession, setFreshSession] = useState(false)
    const [browserSupport, setBrowserSupport] = useState<BrowserSettingsSupport>(NO_BROWSER_SETTINGS)
    const [readOnly, setReadOnly] = useState(false)
    const [readOnlySupported, setReadOnlySupported] = useState(false)
    const [approverChoices, setApproverChoices] = useState<ApproverChoices>({ supported: false, members: [] })
    const [approver, setApprover] = useState<ApproverChoice>(null)
    const [storedApprover, setStoredApprover] = useState<Approver | null>(null)
    const [loading, setLoading] = useState(true)
    const [pending, setPending] = useState<Set<string>>(new Set())
    const [error, setError] = useState<string | null>(null)
    const canManage = useCanManageAgent(agentId)
    const manageReason = canManage ? undefined : boxManageReason
    const lockedBy = useMemo(() => capabilityLockedBy(agentId), [agentId])
    const preset = matchingPreset(families, lockedBy, readOnly)
    const publishPreset = useAgentPresetStore(state => state.setPreset)
    const readOnlyUnavailable = !readOnlyOfferedTo(agentId) ? t('presets.readOnly.notForKind') : readOnlySupported ? undefined : t('presets.readOnly.needsUpdate')

    useEffect(() => {
        setLoading(true)
        setError(null)
        Promise.all([listAgentToolsAction(agentId), getAgentDetailAction(agentId), getBrowserSettingsSupportAction(agentId), getReadOnlySupportAction(agentId), getApproverChoicesAction(agentId)])
            .then(([tools, detail, support, readOnlyHeld, choices]) => {
                if (tools.length === 0 || !detail) {
                    setError(t('unreachable'))
                    return
                }
                setFamilies(tools)
                setSelfImprovement(detail.config.selfImprovement)
                setPaidDataAlwaysAllow(detail.config.paidDataAlwaysAllow)
                setAllowedSites(detail.config.browserAllowedSites)
                setKeepConsentBanners(detail.config.browserKeepConsentBanners ?? false)
                setFreshSession(detail.config.browserFreshSession ?? false)
                setBrowserSupport(support)
                setReadOnly(detail.config.readOnly)
                setReadOnlySupported(readOnlyHeld)
                setApproverChoices(choices)
                setApprover(detail.config.approver?.id ?? null)
                setStoredApprover(detail.config.approver ?? null)
            })
            .catch(() => setError(t('unreachable')))
            .finally(() => setLoading(false))
    }, [agentId, t])

    useEffect(() => {
        if (!loading && !error) publishPreset(agentId, preset)
    }, [agentId, preset, loading, error, publishPreset])

    const withPending = useCallback(async (key: string, apply: () => void, revert: () => void, save: Parameters<typeof updateAgentConfigAction>[1] | (() => Promise<SuccessResult>)) => {
        apply()
        setPending(prev => new Set(prev).add(key))
        const result = typeof save === 'function' ? await save() : await updateAgentConfigAction(agentId, save)
        if (!result.success) {
            revert()
            setError(errorText(result, t('updateFailed')))
        }
        setPending(prev => {
            const s = new Set(prev)
            s.delete(key)
            return s
        })
    }, [agentId, t, errorText])

    const handleToggle = useCallback(
        async (family: string, value: boolean) => {
            const switched = (enabled: boolean) => setFamilies(prev => prev.map(f => (f.family === family ? { ...f, enabled } : f)))
            const leaving = readOnly && leavesReadOnly(family, value)
            const change = family === 'self' ? { selfImprovement: { enabled: value } } : { tools: { [family]: value } }
            await withPending(
                family,
                () => {
                    switched(value)
                    if (family === 'self') setSelfImprovement(prev => (prev ? { ...prev, enabled: value } : prev))
                    if (leaving) setReadOnly(false)
                },
                () => {
                    switched(!value)
                    if (family === 'self') setSelfImprovement(prev => (prev ? { ...prev, enabled: !value } : prev))
                    if (leaving) setReadOnly(true)
                },
                leaving ? { ...change, readOnly: false } : change
            )
        },
        [readOnly, withPending]
    )

    const handlePreset = useCallback(
        async (next: CapabilityPreset) => {
            const previous = { families, readOnly, selfImprovement }
            const patch = presetPatch(next, lockedBy)
            const enabledIn = (family: string): boolean | undefined => (family === 'self' ? patch.selfImprovement?.enabled : patch.tools[family])
            await withPending(
                'preset',
                () => {
                    setFamilies(prev => prev.map(f => ({ ...f, enabled: enabledIn(f.family) ?? f.enabled })))
                    if (patch.selfImprovement) setSelfImprovement(prev => (prev ? { ...prev, enabled: patch.selfImprovement!.enabled } : prev))
                    setReadOnly(patch.readOnly)
                },
                () => {
                    setFamilies(previous.families)
                    setSelfImprovement(previous.selfImprovement)
                    setReadOnly(previous.readOnly)
                },
                () => applyCapabilityPresetAction(agentId, patch)
            )
        },
        [agentId, families, readOnly, selfImprovement, lockedBy, withPending]
    )

    const handleSelfImprovement = useCallback(
        async (key: Exclude<SelfImprovementKey, 'enabled'>, value: boolean) => {
            await withPending(
                key,
                () => setSelfImprovement(prev => (prev ? { ...prev, [key]: value } : prev)),
                () => setSelfImprovement(prev => (prev ? { ...prev, [key]: !value } : prev)),
                { selfImprovement: { [key]: value } }
            )
        },
        [withPending]
    )

    const handlePaidDataAlwaysAllow = useCallback(
        async (value: boolean) => {
            await withPending(
                'paidDataAlwaysAllow',
                () => setPaidDataAlwaysAllow(value),
                () => setPaidDataAlwaysAllow(!value),
                { paidDataAlwaysAllow: value }
            )
        },
        [withPending]
    )

    const handleApprover = useCallback(
        async (next: ApproverChoice) => {
            const previous = approver
            await withPending(
                'approver',
                () => setApprover(next),
                () => setApprover(previous),
                () => setAgentApproverAction(agentId, next)
            )
        },
        [agentId, approver, withPending]
    )

    const handleAllowedSites = useCallback(
        async (next: string[]) => {
            const previous = allowedSites
            await withPending(
                'browserAllowedSites',
                () => setAllowedSites(next),
                () => setAllowedSites(previous),
                () => updateBrowserAllowedSitesAction(agentId, next)
            )
        },
        [agentId, allowedSites, withPending]
    )

    const handleBrowserSetting = useCallback(
        async (setting: BrowserSetting, value: boolean) => {
            const set = setting === 'browserKeepConsentBanners' ? setKeepConsentBanners : setFreshSession
            await withPending(
                setting,
                () => set(value),
                () => set(!value),
                () => updateBrowserSettingAction(agentId, setting, value)
            )
        },
        [agentId, withPending]
    )

    if (loading) {
        return <SkeletonCardGrid rows={6} className="p-3" />
    }

    if (error) {
        return <EmptyState className="h-full" icon={WrenchIcon} title={t('unavailableTitle')} description={error} />
    }

    return (
        <div className="flex flex-col h-full">
            <PanelListHeader>
                <p className="text-xs text-muted-foreground">{t('intro')}</p>
            </PanelListHeader>
            <TooltipProvider>
            <div className="flex flex-col gap-1.5 border-b border-border px-3 py-3">
                <span className="text-sm font-medium">{t('presets.label')}</span>
                <CapabilityPresetSelect preset={preset} pending={pending.has('preset')} disabledReason={manageReason} readOnlyUnavailable={readOnlyUnavailable} onChange={handlePreset} />
                <p className="text-xs text-muted-foreground">{t(`presets.${preset ?? 'custom'}.description`)}</p>
            </div>
            <PanelScroller>
                <PanelGrid>
                {[...families].sort((a, b) => Number(a.family === 'self') - Number(b.family === 'self')).map(family => {
                    const checked = !!family.enabled
                    const isPending = pending.has(family.family)
                    const meta = metaFor(family, capabilities)
                    const isSelf = family.family === 'self'
                    const isPaidData = family.family === 'paidData'
                    const isBrowser = family.family === 'browser' && (browserSupport.allowedSites || browserSupport.keepConsentBanners || browserSupport.freshSession)
                    // Approvals have someone to be addressed to once a second member reaches the coworker.
                    const isApproval = family.family === 'requestApproval' && approverChoices.supported && (approverChoices.members.length > 1 || approver !== null)
                    const expanded = (isSelf || isPaidData || isBrowser || isApproval) && checked
                    return (
                        <div key={family.family} className={cn('flex flex-col gap-2 p-3', PANEL_CARD, PANEL_CARD_INTERACTIVE, expanded && 'col-span-2')}>
                            <div className="flex items-start justify-between gap-2">
                                <Icon icon={meta.icon} size="md" />
                                {isPending ? (
                                    <Loader2Icon className="size-3.5 animate-spin text-muted-foreground shrink-0 mt-1" />
                                ) : (
                                    <TooltipDisabledReason reason={lockedBy(family.family) ? t('lockedByKind') : manageReason} className="shrink-0">
                                        <Switch checked={checked} disabled={!canManage || lockedBy(family.family)} onCheckedChange={value => handleToggle(family.family, value)} className="shrink-0 mt-0.5" />
                                    </TooltipDisabledReason>
                                )}
                            </div>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                                    <span className="text-sm font-medium truncate min-w-0">{meta.label}</span>
                                    {readOnly && checked && READ_ONLY_NARROWED.includes(family.family) && (
                                        <Badge size="xs" tone="cyan" glow={false} className="shrink-0">
                                            {t('presets.readsOnly')}
                                        </Badge>
                                    )}
                                    <Tooltip>
                                        <TooltipTrigger asChild>
                                            <button type="button" aria-label={t('about', { capability: meta.label })} className="text-muted-foreground/60 hover:text-foreground shrink-0 transition-colors">
                                                <InfoIcon className="size-3.5" />
                                            </button>
                                        </TooltipTrigger>
                                        <TooltipContent side="left" className="max-w-65 flex-col items-start">
                                            <p className="text-xs">{meta.help}</p>
                                            {family.tools.length > 0 && (
                                                <div className="mt-1.5 w-full border-t border-background/20 pt-1.5">
                                                    <p className="text-[10px] uppercase tracking-wide text-background/60 mb-1">{t('includes')}</p>
                                                    <ul className="space-y-0.5">
                                                        {family.tools.map(tool => (
                                                            <li key={tool.name} className="text-[11px] text-background/80">
                                                                {tool.description || tool.name}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            )}
                                        </TooltipContent>
                                    </Tooltip>
                                </div>
                                <span className="text-xs text-muted-foreground block line-clamp-2">{meta.blurb}</span>
                            </div>
                            {expanded && isBrowser && browserSupport.allowedSites && (
                                <div className="mt-1 border-t border-border pt-3">
                                    <TooltipDisabledReason reason={manageReason} className="block">
                                        <BrowserAllowedSites sites={allowedSites} disabled={!canManage} onChange={handleAllowedSites} />
                                    </TooltipDisabledReason>
                                </div>
                            )}
                            {expanded && isBrowser && (browserSupport.keepConsentBanners || browserSupport.freshSession) && (
                                <div className="mt-1 flex flex-col border-t border-border pt-1">
                                    {browserSupport.keepConsentBanners && (
                                        <SettingSwitch
                                            label={t('keepConsentBanners.label')}
                                            description={t('keepConsentBanners.description')}
                                            checked={keepConsentBanners}
                                            pending={pending.has('browserKeepConsentBanners')}
                                            disabled={!canManage}
                                            disabledReason={manageReason}
                                            onCheckedChange={value => handleBrowserSetting('browserKeepConsentBanners', value)}
                                        />
                                    )}
                                    {browserSupport.freshSession && (
                                        <SettingSwitch
                                            label={t('freshSession.label')}
                                            description={t('freshSession.description')}
                                            checked={freshSession}
                                            pending={pending.has('browserFreshSession')}
                                            disabled={!canManage}
                                            disabledReason={manageReason}
                                            onCheckedChange={value => handleBrowserSetting('browserFreshSession', value)}
                                        />
                                    )}
                                </div>
                            )}
                            {expanded && isApproval && (
                                <div className="mt-1 flex flex-col border-t border-border pt-1">
                                    <ApproverSetting members={approverChoices.members} value={approver} stored={storedApprover} onChange={handleApprover} disabledReason={manageReason} />
                                </div>
                            )}
                            {expanded && isPaidData && (
                                <div className="mt-1 flex flex-col border-t border-border pt-1">
                                    <SettingSwitch
                                        label={t('paidDataAlwaysAllow.label')}
                                        description={t('paidDataAlwaysAllow.description')}
                                        checked={paidDataAlwaysAllow}
                                        pending={pending.has('paidDataAlwaysAllow')}
                                        disabled={!canManage}
                                        disabledReason={manageReason}
                                        onCheckedChange={handlePaidDataAlwaysAllow}
                                    />
                                </div>
                            )}
                            {expanded && isSelf && selfImprovement && (
                                <div className="mt-1 flex flex-col border-t border-border pt-1">
                                    {SELF_IMPROVEMENT_SUBKEYS.map(key => (
                                        <label key={key} className="flex items-center gap-2 py-1.5 px-1 rounded-md hover:bg-accent/40 transition-colors cursor-pointer">
                                            <span className="flex-1 min-w-0">
                                                <span className="text-sm block truncate">{t(`selfImprovement.${key}.label`)}</span>
                                                <span className="text-xs text-muted-foreground block">{t(`selfImprovement.${key}.description`)}</span>
                                            </span>
                                            {pending.has(key) ? (
                                                <Loader2Icon className="size-3.5 animate-spin text-muted-foreground shrink-0" />
                                            ) : (
                                                <TooltipDisabledReason reason={lockedBy('self') ? t('lockedByKind') : manageReason} className="shrink-0">
                                                    <Switch checked={!!selfImprovement[key]} disabled={!canManage || lockedBy('self')} onCheckedChange={value => handleSelfImprovement(key, value)} className="shrink-0" />
                                                </TooltipDisabledReason>
                                            )}
                                        </label>
                                    ))}
                                </div>
                            )}
                        </div>
                    )
                })}
                </PanelGrid>
            </PanelScroller>
            </TooltipProvider>
        </div>
    )
}
