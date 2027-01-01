'use client'

import type { CatalogEntry, UpdateWorkspaceModels, WorkspaceModels } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { clippedWhileMoving, MOTION } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { Progress } from '@/components/ui/progress'
import { ModelLogo } from '@/components/usage/usage-directory'
import { saveWorkspaceModelsAction } from '@/ee/actions/organization.actions'
import { useErrorText } from '@/hooks/useErrorText'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { cn } from '@/lib/utils'

import { attempt } from '../attempt'
import type { WriteGuard } from '../frame/WriteGuard'
import { modelOfEntry, useEntryText } from '../model-catalog'
import { ModelKey } from '../ModelKey'
import { capOf, draftOf, isInvalidCap, settingsOf, startingDraft, withAllowed, type ModelsDraft } from './own-models-draft'

type Own = WorkspaceModels & { catalog: CatalogEntry[]; defaultCapUsd: number | null; onKey: boolean }
type Saving = 'settings' | 'key' | 'remove'

const UNFOLD = clippedWhileMoving(MOTION.collapse)

type OwnModelsProps = { workspaceId: number; own: Own; held: WriteGuard; onSaved: (models: Own) => void }

// What one client may have apart from its profile: the levels it picks from, its monthly cap, and its own OpenRouter key.
export function OwnModels({ workspaceId, own, held, onSaved }: OwnModelsProps) {
    const t = useTranslations('organization.client.ai')
    const tModels = useTranslations('organization.models.workspace')
    const tKey = useTranslations('organization.models.key')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const errorText = useErrorText()
    const saved = draftOf(own.settings, own.catalog)
    const [draft, setDraft] = useState(saved)
    // A save brings the stored settings back: the draft starts again from them.
    const savedKey = JSON.stringify(saved)
    const [startedFrom, setStartedFrom] = useState(savedKey)
    if (startedFrom !== savedKey) {
        setStartedFrom(savedKey)
        setDraft(saved)
    }
    const [keyShown, setKeyShown] = useState(false)
    const [saving, setSaving] = useState<Saving | null>(null)
    const [error, setError] = useState<string | null>(null)

    const save = async (kind: Saving, change: UpdateWorkspaceModels): Promise<boolean> => {
        setSaving(kind)
        setError(null)
        const result = await attempt(() => saveWorkspaceModelsAction(workspaceId, change))
        setSaving(null)
        if (!result.ok) {
            setError(errorText(result))
            return false
        }
        if (kind !== 'settings') setKeyShown(false)
        onSaved(result.models)
        return true
    }

    const dirty = JSON.stringify(draft) !== savedKey
    const capInvalid = draft !== null && isInvalidCap(draft)
    const cap = draft ? capOf(draft) : own.defaultCapUsd
    const usd = (value: number) => formatNumber(value, locale, { style: 'currency', currency: 'USD' })
    const keyLine = own.keyError ? tKey(own.keyError === 'out_of_funds' ? 'workspace.outOfFunds' : 'workspace.refused') : own.keyHint ? tKey('current', { hint: own.keyHint }) : tModels('key.onOrganization')

    return (
        <div className="flex flex-col">
            <PanelList>
                <PanelToggle title={t('own')} description={t('ownHint')} checked={draft !== null} disabled={saving === 'settings'} onCheckedChange={held.allow((on: boolean) => setDraft(on ? (saved ?? startingDraft(own.catalog, own.defaultCapUsd)) : null))} />
                <PanelRow
                    title={tModels('key.title')}
                    description={<span className={cn(own.keyError && 'text-destructive')}>{keyLine}</span>}
                    actions={
                        <Button variant="outline" size="sm" aria-expanded={keyShown} onClick={held.guard(() => setKeyShown(shown => !shown))}>
                            {t(own.keyHint ? 'changeKey' : 'setKey')}
                        </Button>
                    }
                />
            </PanelList>
            <AnimatePresence initial={false}>
                {error && (
                    <motion.p key="error" {...MOTION.fade} role="alert" className="pt-3 text-sm text-destructive">
                        {error}
                    </motion.p>
                )}
                {keyShown && (
                    <motion.div key="key" {...UNFOLD}>
                        <div className="pt-4">
                            <ModelKey state={{ hint: own.keyHint, error: null }} saving={saving === 'settings' ? null : saving} onSave={key => save('key', { key })} onRemove={() => void save('remove', { key: null })} />
                        </div>
                    </motion.div>
                )}
                {draft && (
                    <motion.div key="levels" {...UNFOLD}>
                        <div className="pt-4">
                            <AllowedLevels catalog={own.catalog} draft={draft} held={held} onChange={setDraft} />
                        </div>
                    </motion.div>
                )}
                {/* A cap only holds what a key pays for. */}
                {own.onKey && (
                    <motion.div key="cap" {...UNFOLD}>
                        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 pt-4 sm:grid-cols-2">
                            <Field label={tModels('cap')} htmlFor="client-model-cap" helperText={tModels(draft ? 'capHelper' : 'capFollows')} error={capInvalid ? tModels('capInvalid') : undefined}>
                                <Input
                                    id="client-model-cap"
                                    inputMode="decimal"
                                    placeholder={tModels('noCap')}
                                    value={draft ? draft.cap : (own.defaultCapUsd ?? '')}
                                    disabled={!draft}
                                    aria-invalid={capInvalid || undefined}
                                    onChange={event => draft && setDraft({ ...draft, cap: event.target.value })}
                                    {...held.field}
                                />
                            </Field>
                            <Field label={tModels('spentLabel')}>
                                <Spent spent={usd(own.spentThisMonthUsd)} cap={cap === null || capInvalid ? null : usd(cap)} ratio={cap && !capInvalid ? own.spentThisMonthUsd / cap : null} />
                            </Field>
                        </div>
                    </motion.div>
                )}
                {dirty && (
                    <motion.div key="save" {...UNFOLD}>
                        <div className="flex justify-end gap-2 pt-4">
                            <Button variant="ghost" size="sm" disabled={saving === 'settings'} onClick={() => setDraft(saved)}>
                                {tModels('discard')}
                            </Button>
                            <Button size="sm" loading={saving === 'settings'} disabled={capInvalid || draft?.allowed.length === 0} onClick={() => void save('settings', { settings: draft && settingsOf(draft, own.catalog) })}>
                                {tCommon('save')}
                            </Button>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}

function AllowedLevels({ catalog, draft, held, onChange }: { catalog: CatalogEntry[]; draft: ModelsDraft; held: WriteGuard; onChange: (draft: ModelsDraft) => void }) {
    const t = useTranslations('organization.models.workspace')
    const textOf = useEntryText()
    const allow = held.allow((id: string, on: boolean) => onChange(withAllowed(draft, on ? [...draft.allowed, id] : draft.allowed.filter(other => other !== id))))
    return (
        <div className="flex flex-col gap-2">
            <p className="text-xs text-muted-foreground tabular-nums">{t('allowedCount', { count: draft.allowed.length, total: catalog.length })}</p>
            <PanelList>
                {catalog.map(entry => {
                    const allowed = draft.allowed.includes(entry.id)
                    const { name, description } = textOf(entry)
                    return (
                        <PanelRow
                            key={entry.id}
                            className={cn(!allowed && 'text-muted-foreground')}
                            leading={
                                <>
                                    <Checkbox size="sm" aria-label={t('allow', { name })} checked={allowed} onCheckedChange={on => allow(entry.id, on === true)} />
                                    <ModelLogo model={modelOfEntry(entry, RERUN_UPSTREAM_MODELS)} small />
                                </>
                            }
                            title={name}
                            description={description || undefined}
                            actions={
                                draft.defaultModel === entry.id ? (
                                    <Badge size="xs" tone="brand" glow={false}>
                                        {t('default')}
                                    </Badge>
                                ) : (
                                    allowed && (
                                        <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" onClick={held.guard(() => onChange({ ...draft, defaultModel: entry.id }))}>
                                            {t('makeDefault')}
                                        </Button>
                                    )
                                )
                            }
                        />
                    )
                })}
            </PanelList>
        </div>
    )
}

// `ratio`: spent over cap, null without a cap.
function Spent({ spent, cap, ratio }: { spent: string; cap: string | null; ratio: number | null }) {
    const t = useTranslations('organization.models.workspace')
    const tone = ratio !== null && ratio >= 1 ? 'destructive' : ratio !== null && ratio >= 0.8 ? 'warning' : 'brand'
    return (
        <div className="flex h-10 items-center gap-3">
            <span className="shrink-0 text-sm font-medium tabular-nums">{cap ? t('spentOf', { spent, cap }) : spent}</span>
            {ratio !== null && <Progress size="md" tone={tone} label={t('spentLabel')} value={ratio * 100} className="min-w-16 flex-1" />}
        </div>
    )
}
