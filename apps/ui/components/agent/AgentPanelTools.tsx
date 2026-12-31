'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { BrowserAllowedSites } from '@/components/agent/BrowserAllowedSites'
import { type CapabilityPreset, READ_ONLY_NARROWED, SET_ON_ADDONS, capabilityLockedBy, leavesReadOnly, matchingPreset, presetPatch, readOnlyOfferedTo } from '@/components/agent/capability-presets'
import { CapabilityPresetSelect } from '@/components/agent/CapabilityPresetSelect'
import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { updateBrowserAllowedSitesAction, updateBrowserSettingAction, type BrowserSetting, type BrowserSettingsSupport } from '@/app/api/_actions/browser-sites.actions'
import { applyCapabilityPresetAction, updateSkillWritingAction } from '@/app/api/_actions/capability-presets.actions'
import { setAgentApproverAction, type ApproverChoices } from '@/app/api/_actions/approver.actions'
import { ApproverSetting, type ApproverChoice } from '@/components/agent/ApproverSetting'
import { Tooltip, TooltipContent, TooltipDisabledReason, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { ENGINE_SELF_IMPROVEMENT_KEYS } from '@/lib/engine/constants'
import type { EngineSelfImprovement, EngineToolFamily } from '@/lib/engine/types'
import type { SuccessResult } from '@/lib/i18n/action-error'
import { ActivityIcon, AudioWaveformIcon, BrainIcon, CalendarClockIcon, CardsIcon, CircleCheckIcon, CoinsIcon, CompassIcon, DatabaseIcon, FolderIcon, GaugeIcon, GlobeIcon, InfoIcon, LayersIcon, Loader2Icon, LockIcon, type LucideIcon, MessageCircleQuestionIcon, MonitorIcon, QuickReplyIcon, TerminalIcon, UserPlus, UsersIcon, WandSparklesIcon, WebhookIcon, WrenchIcon } from '@/lib/icons'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelGrid, PanelList, PanelListHeader, PanelScroller } from '@/components/ui/panel-list'
import { PanelToggle } from '@/components/ui/panel-row'
import { SkeletonCardGrid } from '@/components/ui/skeleton'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useAgentPresetStore } from '@/stores/agent-preset.store'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@rerun/ui/primitives'
import { bestEffort, type Approver } from '@rerun/contracts'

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
    sound: AudioWaveformIcon,
    requestSecret: LockIcon,
} satisfies Record<string, LucideIcon>

type CapabilityFamily = keyof typeof CAPABILITY_ICONS

function useCapabilityMeta(): Record<string, CapabilityMeta> {
    const t = useTranslations('agent.agentPanelTools.capabilities')
    const credits = useWorkspaceFeature('credits')
    return useMemo(
        () =>
            Object.fromEntries(
                (Object.keys(CAPABILITY_ICONS) as CapabilityFamily[]).map(family => {
                    const text = family === 'aiProviders' && !credits ? 'aiProvidersNoCredits' : family
                    return [family, { icon: CAPABILITY_ICONS[family], label: t(`${family}.label`), blurb: t(`${text}.blurb`), help: t(`${text}.help`) }]
                }),
            ),
        [t, credits],
    )
}

type SettingSwitchProps = {
    label: string
    description?: string
    checked: boolean
    pending: boolean
    disabled: boolean
    disabledReason?: string
    onCheckedChange: (value: boolean) => void
}

function SettingSwitch({ label, description, checked, pending, disabled, disabledReason, onCheckedChange }: SettingSwitchProps) {
    return <PanelToggle title={label} description={description} checked={checked} disabled={disabled || pending} disabledReason={disabledReason} onCheckedChange={onCheckedChange} trailing={pending && <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />} />
}

const SUB_LIST = 'bg-background/60'

const NO_BROWSER_SETTINGS: BrowserSettingsSupport = { allowedSites: false, keepConsentBanners: false, freshSession: false }

function capitalize(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1)
}

function metaFor(family: EngineToolFamily, capabilities: Record<string, CapabilityMeta>): CapabilityMeta {
    return capabilities[family.family] ?? { icon: WrenchIcon, label: capitalize(family.family), blurb: family.description, help: family.description }
}

export function AgentPanelTools({ agentId }: AgentPanelToolsProps) {
    const boxManageReason = useAgentPermissionReason('coworkers.edit', agentId)
    const t = useTranslations('agent.agentPanelTools')
    const errorText = useErrorText()
    const capabilities = useCapabilityMeta()
    const credits = useWorkspaceFeature('credits')
    const [families, setFamilies] = useState<EngineToolFamily[]>([])
    const [selfImprovement, setSelfImprovement] = useState<EngineSelfImprovement | null>(null)
    const [paidDataAlwaysAllow, setPaidDataAlwaysAllow] = useState(false)
    const [skillWriting, setSkillWriting] = useState(true)
    const [skillWritingSupported, setSkillWritingSupported] = useState(false)
    const [allowedSites, setAllowedSites] = useState<string[]>([])
    const [keepConsentBanners, setKeepConsentBanners] = useState(false)
    const [freshSession, setFreshSession] = useState(false)
    const [browserSupport, setBrowserSupport] = useState<BrowserSettingsSupport>(NO_BROWSER_SETTINGS)
    const [readOnly, setReadOnly] = useState(false)
    const [onChatgptPlan, setOnChatgptPlan] = useState(false)
    const [readOnlySupported, setReadOnlySupported] = useState(false)
    const [approverChoices, setApproverChoices] = useState<ApproverChoices>({ supported: false, members: [] })
    const [approver, setApprover] = useState<ApproverChoice>(null)
    const [storedApprover, setStoredApprover] = useState<Approver | null>(null)
    const [loading, setLoading] = useState(true)
    const [pending, setPending] = useState<Set<string>>(new Set())
    const [error, setError] = useState<string | null>(null)
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const manageReason = canManage ? undefined : boxManageReason
    const lockedBy = useMemo(() => capabilityLockedBy(agentId), [agentId])
    const preset = useMemo(
        () =>
            selfImprovement &&
            matchingPreset(families.filter(({ family }) => credits || family !== 'paidData'), lockedBy, {
                readOnly,
                selfImprovement,
                browserAllowedSites: allowedSites,
                browserKeepConsentBanners: keepConsentBanners,
                browserFreshSession: freshSession,
                paidDataAlwaysAllow,
                skillWriting,
            }),
        [families, credits, lockedBy, readOnly, selfImprovement, allowedSites, keepConsentBanners, freshSession, paidDataAlwaysAllow, skillWriting]
    )
    const publishPreset = useAgentPresetStore(state => state.setPreset)
    const readOnlyUnavailable = !readOnlyOfferedTo(agentId) ? t('presets.readOnly.notForKind') : readOnlySupported ? undefined : t('presets.readOnly.needsUpdate')

    useEffect(() => {
        setLoading(true)
        setError(null)
        readBootPartFor('agentCapabilities', agentId)
            .then(({ families: listed, config, onChatgptPlan: chatgptPlan, supports, approverChoices: choices }) => {
                setFamilies(listed)
                setSelfImprovement(config.selfImprovement)
                setPaidDataAlwaysAllow(config.paidDataAlwaysAllow)
                setSkillWriting(config.skillWriting)
                setSkillWritingSupported(supports.skillWriting)
                setAllowedSites(config.browserAllowedSites)
                setKeepConsentBanners(config.browserKeepConsentBanners)
                setFreshSession(config.browserFreshSession)
                setBrowserSupport(supports)
                setReadOnly(config.readOnly)
                setOnChatgptPlan(chatgptPlan)
                setReadOnlySupported(supports.readOnly)
                setApproverChoices(choices)
                setApprover(config.approver?.id ?? null)
                setStoredApprover(config.approver ?? null)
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
            const previous = { families, readOnly, selfImprovement, allowedSites, keepConsentBanners, freshSession, paidDataAlwaysAllow, skillWriting }
            const patch = presetPatch(next, lockedBy)
            const enabledIn = (family: string): boolean | undefined => (family === 'self' ? patch.selfImprovement?.enabled : patch.tools?.[family])
            await withPending(
                'preset',
                () => {
                    setFamilies(prev => prev.map(f => ({ ...f, enabled: enabledIn(f.family) ?? f.enabled })))
                    if (patch.selfImprovement) setSelfImprovement(prev => (prev ? { ...prev, ...patch.selfImprovement } : prev))
                    setReadOnly(prev => patch.readOnly ?? prev)
                    setAllowedSites(prev => patch.browserAllowedSites ?? prev)
                    setKeepConsentBanners(prev => patch.browserKeepConsentBanners ?? prev)
                    setFreshSession(prev => patch.browserFreshSession ?? prev)
                    setPaidDataAlwaysAllow(prev => patch.paidDataAlwaysAllow ?? prev)
                    setSkillWriting(prev => patch.skillWriting ?? prev)
                },
                () => {
                    setFamilies(previous.families)
                    setSelfImprovement(previous.selfImprovement)
                    setReadOnly(previous.readOnly)
                    setAllowedSites(previous.allowedSites)
                    setKeepConsentBanners(previous.keepConsentBanners)
                    setFreshSession(previous.freshSession)
                    setPaidDataAlwaysAllow(previous.paidDataAlwaysAllow)
                    setSkillWriting(previous.skillWriting)
                },
                () => applyCapabilityPresetAction(agentId, patch)
            )
        },
        [agentId, families, readOnly, selfImprovement, allowedSites, keepConsentBanners, freshSession, paidDataAlwaysAllow, skillWriting, lockedBy, withPending]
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

    // The tools Skills lists follow: what its runs get is what the panel shows.
    const handleSkillWriting = useCallback(
        async (value: boolean) => {
            await withPending(
                'skillWriting',
                () => setSkillWriting(value),
                () => setSkillWriting(!value),
                async () => {
                    const result = await updateSkillWritingAction(agentId, value)
                    if (result.success) bestEffort(readBootPartFor('agentCapabilities', agentId).then(fresh => setFamilies(prev => prev.map(f => (f.family === 'skills' ? { ...f, tools: fresh.families.find(x => x.family === 'skills')?.tools ?? f.tools } : f)))), 'coworker capability tools')
                    return result
                }
            )
        },
        [agentId, withPending]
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
                {families.filter(({ family }) => (credits || family !== 'paidData') && !SET_ON_ADDONS.includes(family)).sort((a, b) => Number(a.family === 'self') - Number(b.family === 'self')).map(family => {
                    // Sound is a ChatGPT app: off the plan, its switch has nothing to turn on.
                    const unavailable = family.family === 'sound' && !onChatgptPlan
                    const checked = !!family.enabled && !unavailable
                    const isPending = pending.has(family.family)
                    const meta = metaFor(family, capabilities)
                    const isSelf = family.family === 'self'
                    const isPaidData = family.family === 'paidData'
                    const isSkills = family.family === 'skills' && skillWritingSupported
                    const isBrowser = family.family === 'browser' && (browserSupport.allowedSites || browserSupport.keepConsentBanners || browserSupport.freshSession)
                    // Approvals have someone to be addressed to once a second member reaches the coworker.
                    const isApproval = family.family === 'requestApproval' && approverChoices.supported && (approverChoices.members.length > 1 || approver !== null)
                    const expanded = (isSelf || isPaidData || isSkills || isBrowser || isApproval) && checked
                    const locked = lockedBy(family.family)
                    return (
                        <PanelToggle
                            key={family.family}
                            icon={meta.icon}
                            title={meta.label}
                            description={meta.blurb}
                            checked={checked}
                            disabled={!canManage || locked || unavailable || isPending}
                            disabledReason={locked ? t('lockedByKind') : unavailable ? t('soundNeedsChatgpt') : manageReason}
                            onCheckedChange={value => handleToggle(family.family, value)}
                            className={expanded ? '@sm:col-span-2' : undefined}
                            trailing={
                                <>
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
                                    {isPending && <Loader2Icon className="size-3.5 animate-spin text-muted-foreground shrink-0" />}
                                </>
                            }
                        >
                            {(isBrowser || isApproval || isPaidData || isSkills || (isSelf && selfImprovement)) && (
                                <div className="flex flex-col gap-3">
                                    {isBrowser && browserSupport.allowedSites && (
                                        <TooltipDisabledReason reason={manageReason} className="block">
                                            <BrowserAllowedSites sites={allowedSites} disabled={!canManage} onChange={handleAllowedSites} />
                                        </TooltipDisabledReason>
                                    )}
                                    {isBrowser && (browserSupport.keepConsentBanners || browserSupport.freshSession) && (
                                        <PanelList className={SUB_LIST}>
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
                                        </PanelList>
                                    )}
                                    {isApproval && <ApproverSetting members={approverChoices.members} value={approver} stored={storedApprover} onChange={handleApprover} disabledReason={manageReason} />}
                                    {isPaidData && (
                                        <PanelList className={SUB_LIST}>
                                            <SettingSwitch
                                                label={t('paidDataAlwaysAllow.label')}
                                                description={t('paidDataAlwaysAllow.description')}
                                                checked={paidDataAlwaysAllow}
                                                pending={pending.has('paidDataAlwaysAllow')}
                                                disabled={!canManage}
                                                disabledReason={manageReason}
                                                onCheckedChange={handlePaidDataAlwaysAllow}
                                            />
                                        </PanelList>
                                    )}
                                    {isSkills && (
                                        <PanelList className={SUB_LIST}>
                                            <SettingSwitch
                                                label={t('skillWriting.label')}
                                                checked={skillWriting}
                                                pending={pending.has('skillWriting')}
                                                disabled={!canManage || locked}
                                                disabledReason={locked ? t('lockedByKind') : manageReason}
                                                onCheckedChange={handleSkillWriting}
                                            />
                                        </PanelList>
                                    )}
                                    {isSelf && selfImprovement && (
                                        <PanelList className={SUB_LIST}>
                                            {SELF_IMPROVEMENT_SUBKEYS.map(key => (
                                                <SettingSwitch
                                                    key={key}
                                                    label={t(`selfImprovement.${key}.label`)}
                                                    description={t(`selfImprovement.${key}.description`)}
                                                    checked={!!selfImprovement[key]}
                                                    pending={pending.has(key)}
                                                    disabled={!canManage || lockedBy('self')}
                                                    disabledReason={lockedBy('self') ? t('lockedByKind') : manageReason}
                                                    onCheckedChange={value => handleSelfImprovement(key, value)}
                                                />
                                            ))}
                                        </PanelList>
                                    )}
                                </div>
                            )}
                        </PanelToggle>
                    )
                })}
                </PanelGrid>
            </PanelScroller>
            </TooltipProvider>
        </div>
    )
}
