import { APPROVAL_DURATIONS, expiryOf, isFolderRule, isLive, newApproval, remoteAccessModeSchema, timeLeft, type ComputerApprovals as Approvals, type ComputerApprovalsPatch, type RemoteCoworkerApproval } from '@rerun/contracts'
import { useState, type ReactNode } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { Card, SectionTitle, Separator } from '@/components/ui/GroupedList'
import { Icon, type IconName } from '@/components/ui/Icon'
import { MenuItem, MenuToggle, NativeMenu } from '@/components/ui/NativeMenu'
import { fieldOutline } from '@/theme/field'
import { useTheme } from '@/theme/theme'
import { controlSize, fonts, radius, spacing } from '@/theme/tokens'
import type { Coworker } from '@/types/coworker'

type Settings = NonNullable<Approvals['settings']>

type ComputerApprovalsProps = {
    settings: Settings
    coworkers: Coworker[]
    // Why nothing can be changed here, null when it can.
    lockedReason: string | null
    onChange: (patch: ComputerApprovalsPatch) => void
}

const AVATAR = 28

// The web's "Per coworker" of a computer: the coworkers with a mode of their own there, for a while or
// until changed, and what still asks them.
export function ComputerApprovals({ settings, coworkers, lockedReason, onChange }: ComputerApprovalsProps) {
    const t = useTranslations('mobileSettings.computers')
    const listed = settings.coworkers.filter(approval => coworkers.some(coworker => coworker.id === approval.agentId))
    const addable = coworkers.filter(coworker => !listed.some(approval => approval.agentId === coworker.id))
    const locked = lockedReason !== null
    const set = (agentId: string, patch: Partial<RemoteCoworkerApproval> | null) =>
        onChange({ coworkers: patch === null ? settings.coworkers.filter(a => a.agentId !== agentId) : settings.coworkers.map(a => (a.agentId === agentId ? { ...a, ...patch } : a)) })
    const add = (agentId: string) => onChange({ coworkers: [...settings.coworkers, newApproval(agentId, settings.mode)] })

    return (
        <View style={{ gap: spacing.xl }}>
            <View style={{ gap: spacing.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md }}>
                    <View style={{ flex: 1, gap: 2 }}>
                        <SectionTitle>{t('perCoworker')}</SectionTitle>
                        <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                            {t('everyoneElse', { mode: t(`modes.${settings.mode}.label`) })}
                        </AppText>
                    </View>
                    {!locked && addable.length > 0 && (
                        <NativeMenu label={t('add')} trigger={<OutlineTrigger icon="plus" label={t('add')} />}>
                            {addable.map(coworker => (
                                <MenuItem key={coworker.id} label={coworker.name} onPress={() => add(coworker.id)} />
                            ))}
                        </NativeMenu>
                    )}
                </View>
                {listed.length > 0 && (
                    <Card>
                        {listed.map((approval, index) => {
                            const coworker = coworkers.find(c => c.id === approval.agentId)!
                            return (
                                <View key={approval.agentId}>
                                    {index > 0 && <Separator />}
                                    <CoworkerRow coworker={coworker} approval={approval} locked={locked} onChange={patch => set(approval.agentId, patch)} />
                                </View>
                            )
                        })}
                    </Card>
                )}
                {lockedReason && (
                    <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                        {lockedReason}
                    </AppText>
                )}
            </View>
            {listed.some(approval => approval.mode !== 'ask' && isLive(approval.expiresAt)) && <Exclusions entries={settings.askAlways} locked={locked} onChange={askAlways => onChange({ askAlways })} />}
        </View>
    )
}

function CoworkerRow({ coworker, approval, locked, onChange }: { coworker: Coworker; approval: RemoteCoworkerApproval; locked: boolean; onChange: (patch: Partial<RemoteCoworkerApproval> | null) => void }) {
    const t = useTranslations('mobileSettings.computers')
    const theme = useTheme()
    const live = isLive(approval.expiresAt)
    const until = approval.expiresAt === null ? t('noEnd') : live ? t('endsIn', timeLeft(approval.expiresAt)) : t('ended')
    return (
        <View testID={`approval-${coworker.id}`} style={{ padding: spacing.md, gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <CoworkerAvatar coworker={coworker} size={AVATAR} animated={false} />
                <AppText variant="body" numberOfLines={1} style={{ flex: 1 }}>
                    {coworker.name}
                </AppText>
                {!locked && (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('remove')} hitSlop={spacing.sm} onPress={() => onChange(null)}>
                        <Icon name="x" size={16} color={theme.mutedForeground} />
                    </Pressable>
                )}
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <View style={{ flex: 5 }}>
                    <Choice disabled={locked} label={t('modeOf', { name: coworker.name })} value={t(`modes.${approval.mode}.label`)}>
                        {remoteAccessModeSchema.options.map(mode => (
                            <MenuToggle key={mode} label={t(`modes.${mode}.label`)} isOn={approval.mode === mode} onChange={() => onChange({ mode })} />
                        ))}
                    </Choice>
                </View>
                <View style={{ flex: 4 }}>
                    <Choice disabled={locked} label={t('durationOf', { name: coworker.name })} value={until} icon="calendar-clock" warn={!live}>
                        {APPROVAL_DURATIONS.map(duration => (
                            <MenuItem key={duration} label={t(`durations.${duration}`)} onPress={() => onChange({ expiresAt: expiryOf(duration) })} />
                        ))}
                    </Choice>
                </View>
            </View>
        </View>
    )
}

function Choice({ label, value, icon, warn, disabled, children }: { label: string; value: string; icon?: IconName; warn?: boolean; disabled: boolean; children: ReactNode }) {
    const trigger = <OutlineTrigger label={value} icon={icon} chevron warn={warn} disabled={disabled} />
    if (disabled) return trigger
    return (
        <NativeMenu label={label} trigger={trigger}>
            {children}
        </NativeMenu>
    )
}

function OutlineTrigger({ label, icon, chevron, warn, disabled }: { label: string; icon?: IconName; chevron?: boolean; warn?: boolean; disabled?: boolean }) {
    const theme = useTheme()
    const color = warn ? theme.warning : theme.foreground
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, height: controlSize.sm.height, paddingHorizontal: spacing.md, borderRadius: controlSize.sm.radius, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, opacity: disabled ? 0.5 : 1 }}>
            {icon && <Icon name={icon} size={14} color={color} />}
            <AppText variant="footnote" numberOfLines={1} style={{ flex: chevron ? 1 : undefined, color }}>
                {label}
            </AppText>
            {chevron && <Icon name="chevron-down" size={14} color={theme.mutedForeground} />}
        </View>
    )
}

function Exclusions({ entries, locked, onChange }: { entries: string[]; locked: boolean; onChange: (entries: string[]) => void }) {
    const t = useTranslations('mobileSettings.computers')
    const theme = useTheme()
    const [draft, setDraft] = useState('')
    const [focused, setFocused] = useState(false)
    const add = () => {
        const entry = draft.trim()
        if (entry && !entries.includes(entry)) onChange([...entries, entry])
        setDraft('')
    }
    return (
        <View style={{ gap: spacing.sm }}>
            <SectionTitle>{t('exclusions')}</SectionTitle>
            {entries.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }}>
                    {entries.map(entry => (
                        <View key={entry} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: 4, paddingStart: spacing.sm, paddingEnd: locked ? spacing.sm : 4, borderRadius: radius.sm, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card }}>
                            <Icon name={isFolderRule(entry) ? 'folder' : 'terminal'} size={12} color={theme.mutedForeground} />
                            <AppText variant="footnote" numberOfLines={1} style={{ fontFamily: fonts.mono, flexShrink: 1 }}>
                                {entry}
                            </AppText>
                            {!locked && (
                                <Pressable accessibilityRole="button" accessibilityLabel={t('stopAsking', { label: entry })} hitSlop={spacing.sm} onPress={() => onChange(entries.filter(other => other !== entry))}>
                                    <Icon name="x" size={12} color={theme.mutedForeground} />
                                </Pressable>
                            )}
                        </View>
                    ))}
                </View>
            )}
            {!locked && (
                <TextInput
                    testID="exclusion-input"
                    value={draft}
                    onChangeText={setDraft}
                    onSubmitEditing={add}
                    onFocus={() => setFocused(true)}
                    onBlur={() => {
                        setFocused(false)
                        add()
                    }}
                    placeholder={t('exclusionPlaceholder')}
                    placeholderTextColor={theme.mutedForeground}
                    autoCapitalize="none"
                    autoCorrect={false}
                    returnKeyType="done"
                    accessibilityLabel={t('exclusions')}
                    style={{ height: controlSize.md.height, paddingHorizontal: spacing.md, borderRadius: controlSize.md.radius, backgroundColor: theme.card, color: theme.foreground, fontFamily: fonts.mono, fontSize: 14, ...fieldOutline(theme, { focused }) }}
                />
            )}
        </View>
    )
}
