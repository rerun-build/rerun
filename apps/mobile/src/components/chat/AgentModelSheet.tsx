import { REASONING_EFFORT_KEY, reasoningEffortsOf, RERUN_CONNECTION_ID, rerunModelLabel, sameModelChoice, withModelPin, type AgentModels, type ModelChoice, type ReasoningEffort, type SetAgentModelInput } from '@rerun/contracts'
import { router, useFocusEffect } from 'expo-router'
import { Fragment, useCallback, useState, type ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { fetchAgentModels, setAgentModel, setAgentSmartRouting, setModelPin } from '@/api/models'
import { AI_PROVIDERS_ADMIN_ONLY, manageLock, type ManageLock } from '@/auth/access'
import { useAuth, useIsWorkspaceAdmin } from '@/auth/AuthProvider'
import { PlanWindowRow, ReadOnlyNote } from '@/components/providers/bits'
import { AppText } from '@/components/ui/AppText'
import { GlassButton, GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { Card, SectionTitle, Separator } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { ModelRow } from '@/components/ui/ModelRow'
import { MenuItem, MenuSection, MenuToggle, NativeMenu } from '@/components/ui/NativeMenu'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import { confirmModelChange } from '@/data/model-confirmation'
import { messageOf } from '@/data/useAiConnections'
import { useCoworkerAccess } from '@/data/useCoworkerAccess'
import { track } from '@/lib/analytics'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

type Group = AgentModels['groups'][number]
type Model = Group['models'][number]

// The menu at the end of a model row: pin it at the top of the picker or take it off, then the reasoning
// levels the model takes, Default first. Picking a level pins the row's model on the coworker with it,
// as on the web. A pin is the caller's own, so it stays open to someone who may not change the model.
function ModelRowMenu({ id, modelName, pinned, levels, effort, onTogglePin, onPickEffort }: { id: string; modelName: string; pinned: boolean; levels: readonly ReasoningEffort[]; effort: ReasoningEffort | null; onTogglePin: () => void; onPickEffort: ((effort: ReasoningEffort | null) => void) | null }) {
    const theme = useTheme()
    const t = useTranslations('mobileProviders.modelSheet')
    return (
        <NativeMenu
            label={t('rowMenu', { model: modelName })}
            trigger={
                <View testID={id} accessibilityRole="button" accessibilityLabel={t('rowMenu', { model: modelName })} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="ellipsis" size={16} color={theme.mutedForeground} />
                </View>
            }
        >
            <MenuItem label={pinned ? t('unpin') : t('pinToTop')} icon={pinned ? 'pin-off' : 'pin'} onPress={onTogglePin} />
            {onPickEffort && levels.length > 0 && (
                <MenuSection title={t('reasoning')}>
                    {[null, ...levels].map(level => (
                        <MenuToggle key={level ?? 'default'} label={t(REASONING_EFFORT_KEY[level ?? 'default'])} isOn={level === effort} onChange={() => onPickEffort(level)} />
                    ))}
                </MenuSection>
            )}
        </NativeMenu>
    )
}

// The model a coworker runs, pinned on the coworker as the web picker does: every conversation with it
// follows. The groups come from the hub, built by the web picker's own rules.
export function AgentModelSheet({ agentId }: { agentId: string }) {
    const { session, me } = useAuth()
    const [models, setModels] = useState<AgentModels | null>(null)
    // A refused pin says why on its own: the machine has nothing to do with it.
    const [pinError, setPinError] = useState<string | null>(null)
    const [failed, setFailed] = useState(false)
    // A coworker the caller only uses keeps the model its managers picked; the rows stay greyed until
    // the caller's level is known.
    const lock = manageLock(useCoworkerAccess(agentId))
    const workspaceAdmin = useIsWorkspaceAdmin()
    const caller = session && me ? { accessToken: session.access_token, workspaceId: me.workspace.id } : null
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id

    // Read again on focus: a provider added from this sheet comes back with its models.
    useFocusEffect(
        useCallback(() => {
            if (!accessToken || !workspaceId) return
            fetchAgentModels({ accessToken, workspaceId }, agentId)
                .then(setModels)
                .catch(() => setFailed(true))
        }, [accessToken, workspaceId, agentId])
    )

    const addProvider = () => {
        track('connection_cta_clicked', { source: 'ios_model_sheet' })
        router.push('/providers/add')
    }

    // Shown at once; the hub's answer is the list kept, and a refused pin puts the list back.
    const togglePin = async (choice: ModelChoice) => {
        if (!caller || !models) return
        Haptics.selectionAsync()
        const before = models.pinnedToTop ?? []
        const input = { ...choice, pinned: !before.some(pin => sameModelChoice(pin, choice)) }
        setModels(current => current && { ...current, pinnedToTop: withModelPin(before, input) })
        try {
            const saved = await setModelPin(caller, input)
            setModels(current => current && { ...current, pinnedToTop: saved })
            setPinError(null)
        } catch (err) {
            setModels(current => current && { ...current, pinnedToTop: before })
            setPinError(messageOf(err))
        }
    }

    const pick = (choice: SetAgentModelInput) => save(() => setAgentModel(caller!, agentId, choice))
    const pickSmartRouting = () => save(() => setAgentSmartRouting(caller!, agentId, true))

    const save = async (write: () => Promise<void>) => {
        if (!caller || lock.locked) return
        Haptics.selectionAsync()
        // A refused save keeps the sheet open on its notice: the chat would read the old model as if
        // nothing had been asked.
        const saved = await write().then(
            () => true,
            () => false
        )
        if (!saved) return setFailed(true)
        confirmModelChange(agentId)
        router.back()
    }

    return <AgentModelPicker models={models} failed={failed} pinError={pinError} lock={lock} workspaceAdmin={workspaceAdmin} onPick={pick} onPickSmartRouting={pickSmartRouting} onTogglePin={togglePin} onAddProvider={addProvider} onClose={() => router.back()} />
}

// What the sheet draws, apart from where its models come from.
function AgentModelPicker({ models, failed, pinError, lock, workspaceAdmin, onPick, onPickSmartRouting, onTogglePin, onAddProvider, onClose }: { models: AgentModels | null; failed: boolean; pinError: string | null; lock: ManageLock; workspaceAdmin: boolean; onPick: (choice: SetAgentModelInput) => void; onPickSmartRouting: () => void; onTogglePin: (choice: ModelChoice) => void; onAddProvider: () => void; onClose: () => void }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileProviders.modelSheet')

    // On Smart routing the coworker's model is only its fallback: no model row reads as picked.
    const smartRouting = models?.smartRouting
    const routing = smartRouting?.on === true
    const pinned = routing ? null : models?.pinned
    const boxDefault = models?.boxDefault
    const defaultGroup = models?.groups.find(group => group.connectionId === boxDefault?.connectionId)
    const groups = models?.groups ?? []
    // What a chat no route fits runs on, named with its connection: a ChatGPT plan and an OpenAI key
    // serve the same models.
    const fallback = routing ? models?.resolved : null
    const fallbackGroup = fallback ? groups.find(group => group.connectionId === fallback.connectionId) : undefined
    const fallbackLabel = fallback && fallbackGroup ? (fallbackGroup.models.find(model => model.id === fallback.model)?.label ?? fallback.model) : null
    const rerunFallback = fallbackLabel && fallbackGroup?.connectionId === RERUN_CONNECTION_ID ? rerunModelLabel(fallbackGroup.label, fallbackLabel) : null
    const fallbackText = rerunFallback ? t('smartRoutingFallbackModel', { model: rerunFallback }) : fallbackLabel && fallbackGroup ? t('smartRoutingFallback', { model: fallbackLabel, connection: fallbackGroup.label }) : null
    const pins = models?.pinnedToTop ?? []
    const isPinned = (group: Group, model: Model) => pins.some(pin => sameModelChoice(pin, { connectionId: group.connectionId, model: model.id }))
    // A pin whose connection or model is gone is skipped, as on the web.
    const pinnedRows = pins.flatMap(pin => {
        const group = groups.find(candidate => candidate.connectionId === pin.connectionId)
        const model = group?.models.find(candidate => candidate.id === pin.model)
        return group && model ? [{ group, model }] : []
    })
    // The pinned section mixes providers: the connection's name tells two of one provider apart.
    const sharedProviders = new Set(groups.filter((group, index) => groups.findIndex(other => other.provider === group.provider) !== index).map(group => group.provider))

    const renderRow = (group: Group, model: Model, index: number, inPinned: boolean): ReactNode => {
        const selected = pinned?.connectionId === group.connectionId && pinned.model === model.id
        const effort = selected ? (pinned?.effort ?? null) : null
        const detail = effort ? (model.description ? t('withEffort', { description: model.description, effort: t(REASONING_EFFORT_KEY[effort]) }) : t(REASONING_EFFORT_KEY[effort])) : model.description
        const description = inPinned && sharedProviders.has(group.provider) ? (detail ? t('withEffort', { description: group.label, effort: detail }) : group.label) : detail
        // As on the web, the effort goes only when it changes something: an engine older than
        // the setting refuses the field on the Chief of Staff.
        const pickLevel = (level: ReasoningEffort | null) => onPick({ connectionId: group.connectionId, model: model.id, ...(level || effort ? { effort: level } : {}) })
        const onTop = isPinned(group, model)
        // A locked model keeps its menu only to be unpinned.
        const menu = model.locked && !onTop ? null : (
            <ModelRowMenu
                id={`model-menu-${inPinned ? 'pinned-' : ''}${group.connectionId}-${model.id}`}
                modelName={model.label}
                pinned={onTop}
                levels={reasoningEffortsOf(group.provider, model.id)}
                effort={effort}
                onTogglePin={() => onTogglePin({ connectionId: group.connectionId, model: model.id })}
                onPickEffort={lock.locked || model.locked ? null : pickLevel}
            />
        )
        return (
            <Fragment key={`${group.connectionId}:${model.id}`}>
                {index > 0 && <Separator inset={spacing.lg + 20 + spacing.md} />}
                <ModelRow id={`model-${inPinned ? 'pinned-' : ''}${group.connectionId}-${model.id}`} label={model.label} description={description} locked={model.locked} disabled={lock.locked} selected={selected} leading={<ProviderLogo provider={group.provider} size={18} />} trailing={menu} onPress={() => onPick({ connectionId: group.connectionId, model: model.id })} />
            </Fragment>
        )
    }

    // A form sheet lays out its scroll view itself: wrapped in a view, it is laid out at no height.
    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.xl }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <GlassButton symbol="x" label={t('close')} onPress={onClose} />
                    <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, textAlign: 'center' }}>
                        {t('title')}
                    </AppText>
                    <View style={{ width: GLASS_BUTTON_SIZE }} />
                </View>

                {(failed || pinError) && (
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                        {failed ? t('notAnswering') : pinError}
                    </AppText>
                )}

                <ReadOnlyNote reason={lock.reason} />

                {models && (smartRouting || boxDefault) && (
                    <Card>
                        {smartRouting && (
                            <ModelRow
                                id="model-smart-routing"
                                label={t('smartRouting')}
                                description={fallbackText ?? (smartRouting.available || routing ? t('smartRoutingLead') : t('smartRoutingNoRoute'))}
                                selected={routing}
                                disabled={lock.locked || (!smartRouting.available && !routing)}
                                leading={<Icon name="zap" size={16} color={theme.mutedForeground} />}
                                onPress={onPickSmartRouting}
                            />
                        )}
                        {smartRouting && boxDefault && <Separator inset={spacing.lg + 20 + spacing.md} />}
                        {boxDefault && <ModelRow id="model-default" label={t('workspaceDefault')} description={defaultGroup?.models.find(model => model.id === boxDefault.model)?.label ?? boxDefault.model} selected={!pinned && !routing} disabled={lock.locked} leading={<Icon name="layers" size={16} color={theme.mutedForeground} />} onPress={() => onPick({ connectionId: null, model: null })} />}
                    </Card>
                )}

                {pinnedRows.length > 0 && (
                    <View style={{ gap: spacing.sm }}>
                        <SectionTitle>{t('pinned')}</SectionTitle>
                        <Card>{pinnedRows.map((row, index) => renderRow(row.group, row.model, index, true))}</Card>
                    </View>
                )}

                {groups.map(group => {
                    const rest = group.models.filter(model => !isPinned(group, model))
                    if (rest.length === 0) return null
                    return (
                        <View key={group.connectionId} style={{ gap: spacing.sm }}>
                            <SectionTitle>{group.label}</SectionTitle>
                            <Card>
                                {group.planWindows?.length ? (
                                    <>
                                        <View style={{ gap: 10, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: 14 }}>
                                            {group.planWindows.map(window => (
                                                <PlanWindowRow key={window.name} window={window} compact />
                                            ))}
                                        </View>
                                        <Separator inset={0} />
                                    </>
                                ) : null}
                                {rest.map((model, index) => renderRow(group, model, index, false))}
                            </Card>
                        </View>
                    )
                })}

                {models && (
                    <View style={{ gap: spacing.sm }}>
                        <Card>
                            <ModelRow id="model-add-provider" label={t('addProvider')} selected={false} disabled={!workspaceAdmin} leading={<Icon name="plus" size={15} bold color={theme.foreground} />} onPress={onAddProvider} />
                        </Card>
                        {!workspaceAdmin && <ReadOnlyNote reason={AI_PROVIDERS_ADMIN_ONLY} />}
                    </View>
                )}
        </ScrollView>
    )
}
