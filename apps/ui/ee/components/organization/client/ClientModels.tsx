'use client'

import { track } from '@rerun/analytics/client'
import type { AiLevelInput, AiProfile, CatalogEntry, CreateModelKey } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { ModelLogo } from '@/components/usage/usage-directory'
import { assignAiProfileAction, createModelKeyAction, updateAiProfileAction } from '@/ee/actions/organization-ai-profiles.actions'
import { allowedEntries } from '@/ee/lib/llm/workspace-model-route'
import { useActionRead } from '@/hooks/useActionRead'
import { PencilIcon } from '@/lib/icons'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { readFromHub } from '@/lib/reads/read-from-hub'

import { attempt } from '../attempt'
import { useWriteGuard } from '../frame/WriteGuard'
import { modelOfEntry, useEntryText } from '../model-catalog'
import { AiProfileDialog } from '../models/AiProfileDialog'
import { useModelName, useSourceName } from '../models/level-models'
import { PayerMark } from '../models/ProfileParts'
import { Section } from '../parts'
import { markConsoleChanged } from '../useConsoleData'
import { OwnModels } from './OwnModels'
import { PendingSection } from './PendingSection'
import { ProfilePicker } from './ProfilePicker'
import { profileOf, useProfileLine, withClientOn } from './profiles'
import { useSettingChange } from './useSettingChange'

type ClientModelsProps = { workspaceId: number; clientName: string; trial: boolean }

// Its models spend the organization's money: owners only, like the Models page.
export function ClientModels({ workspaceId, clientName, trial }: ClientModelsProps) {
    const t = useTranslations('organization.client')
    const tCustom = useTranslations('organization.models.custom.confirm')
    const held = useWriteGuard('owner')
    const profileLine = useProfileLine(workspaceId)
    const textOf = useEntryText()
    const read = useActionRead(String(workspaceId), () => readFromHub('clientModels', workspaceId))
    const change = useSettingChange('ai', read)
    const modelName = useModelName(read.data?.openRouterModels ?? [])
    const sourceName = useSourceName(read.data?.keys ?? [])
    const [editing, setEditing] = useState(false)
    // Its own models and key go when it takes a profile: asked first.
    const [leavingFor, setLeavingFor] = useState<AiProfile | null>(null)
    if (!read.data) return <PendingSection title={t('ai.title')} rows={3} read={read} />

    const { profiles, keys, own, openRouterModels } = read.data
    const custom = own.settings !== null || own.keyHint !== null
    const profile = custom ? undefined : (profileOf(profiles, workspaceId) ?? profiles.find(({ isDefault }) => isDefault))
    const levels: (CatalogEntry & { keyId?: string | null })[] = profile ? profile.levels : allowedEntries(own)
    const waitsForPlan = trial && !!profile?.levels.some(({ keyId }) => keyId === null)

    const assign = async (to: AiProfile) => {
        const result = await change({
            next: current => ({ ...current, profiles: withClientOn(current.profiles, to.id, workspaceId), own: { ...current.own, settings: null, keyHint: null, keyError: null } }),
            save: () => assignAiProfileAction(to.id, [workspaceId]),
            custom: false,
        })
        // The catalogue and the cap it runs on follow the profile.
        if (result.ok) read.retry()
    }

    const saveProfile = async (input: { name: string; levels: AiLevelInput[] }) => {
        if (!profile) return { ok: false as const, code: 'generic' }
        const result = await attempt(() => updateAiProfileAction(profile.id, input))
        if (!result.ok) return result
        markConsoleChanged()
        track('client_profile_saved', { kind: 'ai' })
        read.update(current => ({ ...current, profiles: current.profiles.map(item => (item.id === profile.id ? result.profile : item)) }))
        // The models a new key opens come from the hub.
        read.retry()
        return result
    }

    const addKey = async (input: CreateModelKey) => {
        const result = await attempt(() => createModelKeyAction(input))
        if (result.ok) {
            markConsoleChanged()
            read.update(current => ({ ...current, keys: [...current.keys, result.key] }))
        }
        return result
    }

    const line = profile ? profileLine(profile) : t('profile.customLine')
    return (
        <Section
            title={t('ai.title')}
            description={waitsForPlan ? t('ai.trial', { line }) : line}
            actions={
                <ProfilePicker
                    section={t('ai.title')}
                    profiles={profiles}
                    value={profile}
                    held={held}
                    onPick={to => (custom ? setLeavingFor(to) : void assign(to))}
                    edit={
                        profile && (
                            <Button variant="ghost" size="icon-sm" aria-label={t('profile.edit', { name: profile.name })} className="text-muted-foreground" onClick={held.guard(() => setEditing(true))}>
                                <PencilIcon />
                            </Button>
                        )
                    }
                />
            }
        >
            <PanelList>
                {levels.map(level => {
                    const model = modelOfEntry(level, RERUN_UPSTREAM_MODELS)
                    // On its own settings, only a key of its own says who pays.
                    const payer = level.keyId !== undefined ? sourceName(level.keyId) : own.keyHint ? t('ai.ownKeyPays') : null
                    return (
                        <PanelRow
                            key={level.id}
                            leading={<ModelLogo model={model} />}
                            title={modelName(model)}
                            description={textOf(level).name}
                            actions={
                                payer && (
                                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                                        <PayerMark keyId={level.keyId === undefined ? 'own' : level.keyId} />
                                        <span className="max-w-40 truncate">{payer}</span>
                                    </span>
                                )
                            }
                        />
                    )
                })}
            </PanelList>
            <OwnModels
                workspaceId={workspaceId}
                own={own}
                held={held}
                onSaved={models => {
                    markConsoleChanged()
                    const onProfile = models.settings === null && models.keyHint === null
                    track('client_settings_changed', { setting: 'ai', custom: !onProfile })
                    read.update(current => ({ ...current, own: models }))
                    // Which profile it is back on, or has left, comes from the hub.
                    read.retry()
                }}
            />
            {profile && <AiProfileDialog open={editing} profile={profile} keys={keys} openRouterModels={openRouterModels} fromClient onOpenChange={setEditing} onSave={saveProfile} onAddKey={addKey} />}
            <ConfirmDialog
                open={leavingFor !== null}
                onOpenChange={open => !open && setLeavingFor(null)}
                title={tCustom('title', { client: clientName, profile: leavingFor?.name ?? '' })}
                description={tCustom('line')}
                confirmLabel={t('profile.use')}
                confirmVariant="default"
                onConfirm={() => leavingFor && void assign(leavingFor)}
            />
        </Section>
    )
}
