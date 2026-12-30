import type { WorkspaceVault, WorkspaceVaultCoworker, WorkspaceVaultEntry } from '@rerun/contracts'
import { useState, type ReactNode } from 'react'
import { Alert, View } from 'react-native'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { setVaultEntryAccess } from '@/api/vault'

import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { Card, Separator } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { Switch } from '@/components/ui/Switch'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

export type Access = { everyone: boolean; ids: string[] }

const accessOf = (entry: Pick<WorkspaceVaultEntry, 'sharedWithAll' | 'coworkerIds'>): Access => ({ everyone: entry.sharedWithAll, ids: entry.coworkerIds })

// One change the person made, as the hub takes it: every coworker, or some switched on or off.
export type AccessChange = { everyone: boolean } | { agentIds: string[]; on: boolean }

const AVATAR = 32
const INSET = spacing.lg + AVATAR + spacing.md

function AccessRow({ avatar, label, detail, value, disabled, onChange }: { avatar: ReactNode; label: string; detail?: string; value: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            {avatar}
            <View style={{ flex: 1, minWidth: 0 }}>
                <AppText variant="body" numberOfLines={1}>
                    {label}
                </AppText>
                {detail && (
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {detail}
                    </AppText>
                )}
            </View>
            <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={label} />
        </View>
    )
}

// "Who can use it?": every coworker (the ones created later too), or one by one, the Chief of Staff
// first, then each Box with a switch for all of it. A switch the member may not move stays grey.
export function AccessList({ vault, access, onChange }: { vault: Pick<WorkspaceVault, 'coworkers' | 'boxes' | 'isAdmin'>; access: Access; onChange: (change: AccessChange) => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.access')
    const tVault = useTranslations('mobileCommon.vault')
    const has = (id: string) => access.everyone || access.ids.includes(id)
    const foreman = vault.coworkers.filter(coworker => !coworker.boxId)
    const boxes = vault.boxes.map(box => ({ box, members: vault.coworkers.filter(coworker => coworker.boxId === box.id) })).filter(({ members }) => members.length > 0)
    const manageable = vault.coworkers.some(coworker => coworker.canManage)
    const avatarOf = (coworker: WorkspaceVaultCoworker) => <CoworkerAvatar coworker={{ ...coworker, status: 'idle' }} size={AVATAR} animated={false} facing="right" />
    const row = (coworker: WorkspaceVaultCoworker) => <AccessRow key={coworker.id} avatar={avatarOf(coworker)} label={coworker.name} value={has(coworker.id)} disabled={access.everyone || !coworker.canManage} onChange={on => onChange({ agentIds: [coworker.id], on })} />

    return (
        <View style={{ gap: spacing.md }}>
            <AppText variant="headline">{t('title')}</AppText>
            <Card>
                <AccessRow
                    avatar={
                        <View style={{ width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
                            <Icon name="users" size={16} color={theme.foreground} />
                        </View>
                    }
                    label={t('everyone')}
                    detail={t('everyoneDetail')}
                    value={access.everyone}
                    disabled={!vault.isAdmin}
                    onChange={everyone => onChange({ everyone })}
                />
                {foreman.map(coworker => (
                    <View key={coworker.id}>
                        <Separator inset={INSET} />
                        {row(coworker)}
                    </View>
                ))}
            </Card>
            {boxes.map(({ box, members }) => {
                const count = members.filter(member => has(member.id)).length
                const movable = members.filter(member => member.canManage)
                return (
                    <Card key={box.id}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.lg }}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <AppText variant="footnote" medium numberOfLines={1} style={{ textTransform: 'uppercase', letterSpacing: 0.4 }}>
                                    {box.name}
                                </AppText>
                                <AppText variant="caption" tone="muted">
                                    {t('boxCount', { count, total: members.length })}
                                </AppText>
                            </View>
                            <Switch value={count === members.length} onValueChange={on => onChange({ agentIds: movable.map(member => member.id), on })} disabled={access.everyone || movable.length === 0} accessibilityLabel={t('wholeBox', { name: box.name })} />
                        </View>
                        {members.map(member => (
                            <View key={member.id}>
                                <Separator inset={INSET} />
                                {row(member)}
                            </View>
                        ))}
                    </Card>
                )
            })}
            {!manageable && (
                <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.xs }}>
                    {tVault('manageBox')}
                </AppText>
            )}
        </View>
    )
}

export function applyAccessChange(access: Access, change: AccessChange): Access {
    if ('everyone' in change) return { everyone: change.everyone, ids: access.ids }
    const ids = change.on ? [...new Set([...access.ids, ...change.agentIds])] : access.ids.filter(id => !change.agentIds.includes(id))
    return { everyone: false, ids }
}

const NO_ACCESS: Access = { everyone: false, ids: [] }

// "Who can use it?" of an entry: the switches move at once, and a refusal of the hub puts them back and says why.
// `itemId` may come before `entry`: an entry just added, until the Vault is read again.
export function useEntryAccess({ caller, itemId, entry, onSaved }: { caller: Caller | null; itemId: string | null; entry: WorkspaceVaultEntry | null; onSaved: () => void }) {
    const t = useTranslations('mobileConnectors.entry')
    const [access, setAccess] = useState<Access | null>(null)
    const shown = access ?? (entry ? accessOf(entry) : NO_ACCESS)
    const change = (next: AccessChange) => {
        if (!caller || !itemId) return
        const before = shown
        setAccess(applyAccessChange(before, next))
        setVaultEntryAccess(caller, itemId, next).then(onSaved, err => {
            setAccess(before)
            Alert.alert(t('failed'), err instanceof Error ? err.message : undefined)
        })
    }
    return { access: shown, change }
}
