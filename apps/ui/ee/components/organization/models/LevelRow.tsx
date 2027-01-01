'use client'

import { RERUN_TIERS, type OpenRouterModel, type OrganizationModelKey, type RerunTier } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ModelLogo } from '@/components/usage/usage-directory'
import { RERUN_UPSTREAM_MODELS } from '@/lib/engine/constants'
import { ChevronDownIcon, PlusIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { useEntryText } from '../model-catalog'
import { ModelFacts, OpenRouterPicker } from '../OpenRouterPicker'
import type { LevelDraft } from './level-draft'
import { modelIdOf, useModelName, useSourceName } from './level-models'
import { PayerMark } from './ProfileParts'

const CREDITS = 'credits'
const ADD_KEY = 'add-key'

type LevelRowProps = {
    draft: LevelDraft
    // The levels of the credits this row may take: its own, and the ones no other row holds.
    tiers: RerunTier[]
    keys: OrganizationModelKey[]
    openRouterModels: OpenRouterModel[]
    onText: (change: { name?: string; description?: string }) => void
    onSource: (keyId: string | null) => void
    onTier: (tier: RerunTier) => void
    onModel: (model: OpenRouterModel | null) => void
    onAddKey: () => void
    onRemove?: () => void
}

// One level: its name, what pays for it, and a model that source runs. On a phone the last two go under the name.
export function LevelRow({ draft, tiers, keys, openRouterModels, onText, onSource, onTier, onModel, onAddKey, onRemove }: LevelRowProps) {
    const t = useTranslations('organization.models.level')
    const textOf = useEntryText()
    const [open, setOpen] = useState(false)
    const detailsId = useId()
    const { level } = draft
    const shown = textOf(level)
    const name = draft.name.trim() || shown.name
    return (
        <div>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 pb-0.5 sm:grid-cols-[8rem_minmax(0,11rem)_minmax(0,1fr)_auto]">
                <Input aria-label={t('name')} placeholder={shown.name || t('namePlaceholder')} value={draft.name} maxLength={40} onChange={event => onText({ name: event.target.value })} />
                <div className="flex shrink-0 justify-self-end text-muted-foreground sm:order-last">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('more', { name })} aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>
                        <ChevronDownIcon className={cn('transition-transform duration-(--motion-fast) ease-standard', open && 'rotate-180')} />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('remove', { name })} disabled={!onRemove} onClick={onRemove}>
                        <XIcon />
                    </Button>
                </div>
                <div className="min-w-0 max-sm:col-span-2 [&>button]:w-full">
                    <SourceSelect label={t('source', { name })} keyId={level.keyId} creditsOffered={tiers.length > 0} keys={keys} onChange={onSource} onAddKey={onAddKey} />
                </div>
                <div className="min-w-0 max-sm:col-span-2 [&>button]:w-full">
                    {level.keyId === null ? <TierSelect key={level.tier} label={t('model', { name })} tier={level.tier} tiers={tiers} openRouterModels={openRouterModels} onChange={onTier} /> : <ModelButton label={t('model', { name })} modelId={modelIdOf(level)} openRouterModels={openRouterModels} onPick={onModel} />}
                </div>
            </div>
            <div id={detailsId}>
                <AnimatePresence initial={false}>
                    {open && (
                        <motion.div key="details" {...MOTION.collapse} className="overflow-hidden">
                            <LevelDetails draft={draft} openRouterModels={openRouterModels} placeholder={shown.description || t('descriptionPlaceholder')} onDescription={description => onText({ description })} onBuiltIn={level.keyId !== null && level.tier && level.model ? () => onModel(null) : undefined} />
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </div>
    )
}

type SourceSelectProps = { label: string; keyId: string | null; creditsOffered: boolean; keys: OrganizationModelKey[]; onChange: (keyId: string | null) => void; onAddKey: () => void }

// Radix answers an empty value when the options change under the one picked: it is no choice.
function SourceSelect({ label, keyId, creditsOffered, keys, onChange, onAddKey }: SourceSelectProps) {
    const t = useTranslations('organization.models')
    const sourceName = useSourceName(keys)
    const pick = (next: string) => {
        if (next === ADD_KEY) onAddKey()
        else if (next) onChange(next === CREDITS ? null : next)
    }
    return (
        <Select value={keyId ?? CREDITS} onValueChange={pick}>
            <SelectTrigger aria-label={label} className="min-w-0">
                <span className="flex min-w-0 items-center gap-2">
                    <PayerMark keyId={keyId} />
                    <SelectValue>
                        <span className="truncate">{sourceName(keyId)}</span>
                    </SelectValue>
                </span>
            </SelectTrigger>
            <SelectContent position="popper" align="start">
                {(creditsOffered || keyId === null) && (
                    <SelectItem value={CREDITS}>
                        <PayerMark keyId={null} />
                        {sourceName(null)}
                    </SelectItem>
                )}
                {keys.map(key => (
                    <SelectItem key={key.id} value={key.id}>
                        <PayerMark keyId={key.id} />
                        {sourceName(key.id)}
                    </SelectItem>
                ))}
                <SelectSeparator />
                <SelectItem value={ADD_KEY}>
                    <PlusIcon />
                    {t('keys.addShort')}
                </SelectItem>
            </SelectContent>
        </Select>
    )
}

type TierSelectProps = { label: string; tier: RerunTier | null; tiers: RerunTier[]; openRouterModels: OpenRouterModel[]; onChange: (tier: RerunTier) => void }

// The credits run Rerun's three levels: two of them may run the same model, so each says its own name.
function TierSelect({ label, tier, tiers, openRouterModels, onChange }: TierSelectProps) {
    const t = useTranslations('organization.models.tiers')
    const modelName = useModelName(openRouterModels)
    const pick = (next: string) => {
        const picked = RERUN_TIERS.find(candidate => candidate === next)
        if (picked) onChange(picked)
    }
    const line = (of: RerunTier) => (
        <span className="flex min-w-0 items-center gap-2">
            <ModelLogo model={RERUN_UPSTREAM_MODELS[of]} small />
            <span className="truncate">{t(of)}</span>
            <span className="truncate text-muted-foreground">{modelName(RERUN_UPSTREAM_MODELS[of])}</span>
        </span>
    )
    return (
        <Select value={tier ?? undefined} onValueChange={pick}>
            <SelectTrigger aria-label={label} className="min-w-0">
                <SelectValue>{tier && line(tier)}</SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" align="start">
                {RERUN_TIERS.map(candidate => (
                    <SelectItem key={candidate} value={candidate} disabled={!tiers.includes(candidate)}>
                        {line(candidate)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}

function ModelButton({ label, modelId, openRouterModels, onPick }: { label: string; modelId: string; openRouterModels: OpenRouterModel[]; onPick: (model: OpenRouterModel) => void }) {
    const t = useTranslations('organization.models.level')
    const modelName = useModelName(openRouterModels)
    return (
        <OpenRouterPicker models={openRouterModels} added={new Set([modelId])} onPick={onPick} align="start">
            <Button type="button" variant="outline" aria-label={label} className="min-w-0 justify-between font-normal">
                <span className="flex min-w-0 items-center gap-2">
                    {modelId && <ModelLogo model={modelId} small />}
                    <span className={cn('truncate', !modelId && 'text-muted-foreground')}>{modelId ? modelName(modelId) : t('pickModel')}</span>
                </span>
                <ChevronDownIcon className="text-muted-foreground" />
            </Button>
        </OpenRouterPicker>
    )
}

type LevelDetailsProps = { draft: LevelDraft; openRouterModels: OpenRouterModel[]; placeholder: string; onDescription: (description: string) => void; onBuiltIn?: () => void }

// The line the client reads under the level, and what stands behind it.
function LevelDetails({ draft: { level, description }, openRouterModels, placeholder, onDescription, onBuiltIn }: LevelDetailsProps) {
    const t = useTranslations('organization.models.level')
    const locale = useLocale()
    const id = useId()
    const modelId = modelIdOf(level)
    const listed = openRouterModels.find(model => model.id === modelId)
    return (
        <div className="space-y-2 pt-1.5 pb-3">
            <Field label={t('description')} htmlFor={id}>
                <Input id={id} value={description} maxLength={80} placeholder={placeholder} onChange={event => onDescription(event.target.value)} />
            </Field>
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {modelId && <span className="max-w-full truncate font-mono">{modelId}</span>}
                {listed && level.keyId !== null ? <ModelFacts model={listed} /> : level.contextLength !== null && <span className="tabular-nums">{t('context', { context: formatNumber(level.contextLength, locale, { notation: 'compact' }) })}</span>}
                {level.id && <span>{t('alias', { id: level.id })}</span>}
                {onBuiltIn && (
                    <Button type="button" variant="ghost" size="xs" onClick={onBuiltIn}>
                        {t('builtInModel')}
                    </Button>
                )}
            </div>
        </div>
    )
}
