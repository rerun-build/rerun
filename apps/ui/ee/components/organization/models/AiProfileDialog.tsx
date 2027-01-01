'use client'

import { AI_PROFILE_NAME_MAX, RERUN_LEVELS, type AiLevelInput, type AiProfile, type CreateModelKey, type OpenRouterModel, type OrganizationModelKey } from '@rerun/contracts'
import { MOTION } from '@rerun/ui/motion'
import { PanelSection } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'
import { BrainIcon, PlusIcon } from '@/lib/icons'

import { useEntryText } from '../model-catalog'
import type { ConsoleResult } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'
import { draftsOf, freeTiers, isComplete, levelOf, newDraft, withModel, withSource, withTier, type LevelDraft } from './level-draft'
import { LevelRow } from './LevelRow'
import { ModelKeyDialog } from './ModelKeyDialog'

type SaveAiProfile = (input: { name: string; levels: AiLevelInput[] }) => Promise<ConsoleResult>
// Answers once `keys` holds the new one.
export type AddModelKey = (input: CreateModelKey) => Promise<ConsoleResult<{ key: OrganizationModelKey }>>

type AiProfileDialogProps = {
    open: boolean
    // The one changed; null makes a new one.
    profile: AiProfile | null
    keys: OrganizationModelKey[]
    openRouterModels: OpenRouterModel[]
    // Opened from the page of one client: what is changed here still reaches every client on the profile.
    fromClient?: boolean
    onOpenChange: (open: boolean) => void
    onSave: SaveAiProfile
    onAddKey: AddModelKey
}

export function AiProfileDialog({ open, onOpenChange, ...form }: AiProfileDialogProps) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={open} onOpenChange={dialog.onOpenChange}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">{open && <ProfileForm key={form.profile?.id ?? 'new'} {...form} hold={dialog.hold} onClose={dialog.close} />}</DialogContent>
        </Dialog>
    )
}

type ProfileFormProps = Omit<AiProfileDialogProps, 'open' | 'onOpenChange'> & { hold: Hold; onClose: () => void }

function ProfileForm({ profile, keys, openRouterModels, fromClient = false, onSave, onAddKey, hold, onClose }: ProfileFormProps) {
    const t = useTranslations('organization.models.dialog')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const textOf = useEntryText()
    const [name, setName] = useState(profile?.name ?? '')
    const [drafts, setDrafts] = useState(() => draftsOf(profile?.levels ?? RERUN_LEVELS, textOf, profile !== null))
    // Which row asked for a key that is not there yet: one of the list, or the next one.
    const [keyFor, setKeyFor] = useState<number | 'new' | null>(null)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const ready = !!name.trim() && drafts.every(isComplete)

    const update = (row: number, change: (draft: LevelDraft, all: LevelDraft[]) => LevelDraft) => setDrafts(all => all.map(draft => (draft.row === row ? change(draft, all) : draft)))

    const add = (keyIds: string[]) => {
        const draft = newDraft(drafts, keyIds, textOf)
        if (draft) setDrafts([...drafts, draft])
        else setKeyFor('new')
    }

    const addKey = async (input: CreateModelKey) => {
        const result = await onAddKey(input)
        if (!result.ok) return result
        if (keyFor === 'new') add([result.key.id])
        else if (keyFor !== null) update(keyFor, (draft, all) => withSource(draft, result.key.id, all, textOf))
        return result
    }

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!ready || saving) return
        setSaving(true)
        setError(null)
        const saved = name.trim()
        const result = await hold(() => onSave({ name: saved, levels: drafts.map(draft => levelOf(draft, textOf)) }))
        setSaving(false)
        if (!result.ok) return setError(errorText(result))
        toast.success(t(profile ? 'saved' : 'created', { name: saved }))
        onClose()
    }

    const clients = profile?.workspaceIds.length ?? 0
    const description = !profile ? t('line') : fromClient ? t('everyClient', { name: profile.name }) : clients > 0 ? t('inUse', { count: clients }) : t('line')
    return (
        <>
            <form onSubmit={event => void submit(event)} className="flex min-w-0 flex-col gap-5">
                <DialogHeaderBar icon={BrainIcon} title={profile ? t('editTitle', { name: profile.name }) : t('newTitle')} description={description} />
                <Field label={t('name')} htmlFor="ai-profile-name">
                    <Input id="ai-profile-name" autoFocus autoComplete="off" placeholder={t('namePlaceholder')} value={name} maxLength={AI_PROFILE_NAME_MAX} onChange={event => setName(event.target.value)} />
                </Field>
                <PanelSection label={t('levels')} description={t('levelsLine')}>
                    <AnimatePresence initial={false}>
                        {drafts.map(draft => (
                            <motion.div key={draft.row} {...MOTION.collapse} className="-mx-1 overflow-hidden px-1 pt-0.5">
                                <LevelRow
                                    draft={draft}
                                    tiers={freeTiers(drafts, draft)}
                                    keys={keys}
                                    openRouterModels={openRouterModels}
                                    onText={change => update(draft.row, current => ({ ...current, ...change }))}
                                    onSource={keyId => update(draft.row, (current, all) => withSource(current, keyId, all, textOf))}
                                    onTier={tier => update(draft.row, current => withTier(current, tier, textOf))}
                                    onModel={model => update(draft.row, (current, all) => withModel(current, model, all, textOf))}
                                    onAddKey={() => setKeyFor(draft.row)}
                                    onRemove={drafts.length > 1 ? () => setDrafts(drafts.filter(other => other.row !== draft.row)) : undefined}
                                />
                            </motion.div>
                        ))}
                    </AnimatePresence>
                    <div>
                        <Button type="button" variant="outline" size="xs" onClick={() => add(keys.map(key => key.id))}>
                            <PlusIcon />
                            {t('addLevel')}
                        </Button>
                    </div>
                </PanelSection>
                {error && (
                    <p role="alert" className="text-sm text-destructive">
                        {error}
                    </p>
                )}
                <DialogFooter>
                    <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
                        {tCommon('cancel')}
                    </Button>
                    <Button type="submit" loading={saving} disabled={!ready}>
                        {profile ? tCommon('save') : t('create')}
                    </Button>
                </DialogFooter>
            </form>
            {/* Beside the form, not in it: a submit bubbles through React's tree. */}
            <ModelKeyDialog open={keyFor !== null} modelKey={null} onOpenChange={open => !open && setKeyFor(null)} onSave={addKey} />
        </>
    )
}
