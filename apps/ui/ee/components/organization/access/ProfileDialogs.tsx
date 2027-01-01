'use client'

import { ACCESS_PROFILE_NAME_MAX, WORKSPACE_ACCESS_PRESETS, type AccessProfile, type WorkspaceAccessPreset } from '@rerun/contracts'
import { ChoiceCards } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import { useState, type ComponentProps, type FormEvent, type ReactNode } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'
import { PencilIcon, SlidersHorizontalIcon } from '@/lib/icons'

import type { ConsoleResult } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'
import { PRESET_SCALE } from './features'
import type { CreateProfile } from './profiles'

type NewProfileProps = { onCreate: CreateProfile; onCreated: (profile: AccessProfile) => void }

export function NewProfileDialog({ open, onOpenChange, ...form }: NewProfileProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { hold, close, onOpenChange: change } = useHeldDialog(onOpenChange)
    return (
        <Dialog open={open} onOpenChange={change}>
            <DialogContent className="sm:max-w-xl">{open && <NewProfileForm {...form} hold={hold} onClose={close} />}</DialogContent>
        </Dialog>
    )
}

function NewProfileForm({ onCreate, onCreated, hold, onClose }: NewProfileProps & { hold: Hold; onClose: () => void }) {
    const t = useTranslations('organization.access')
    const [start, setStart] = useState<WorkspaceAccessPreset>('standard')
    const create = async (name: string) => {
        const result = await hold(() => onCreate({ name, features: { ...WORKSPACE_ACCESS_PRESETS[start], chiefOfStaff: false }, from: start }))
        if (result.ok) onCreated(result.profile)
        return result
    }
    return (
        <NameForm header={{ icon: SlidersHorizontalIcon, title: t('create.title'), description: t('create.line') }} submitLabel={t('create.submit')} onSubmit={create} onClose={onClose}>
            <Field label={t('start.title')}>
                <ChoiceCards label={t('start.title')} value={start} onChange={setStart} className="sm:grid-flow-row sm:grid-cols-3" options={PRESET_SCALE.map(preset => ({ value: preset, label: t(`presets.${preset}`), summary: t(`starts.${preset}`) }))} />
            </Field>
        </NameForm>
    )
}

type RenameProfileProps = { profile: AccessProfile | null; onClose: () => void; onRename: (profile: AccessProfile, name: string) => Promise<ConsoleResult> }

export function RenameProfileDialog({ profile, onClose, onRename }: RenameProfileProps) {
    const t = useTranslations('organization.access')
    const tCommon = useTranslations('common')
    const { hold, close, onOpenChange } = useHeldDialog(open => !open && onClose())
    return (
        <Dialog open={!!profile} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">{profile && <NameForm header={{ icon: PencilIcon, title: t('renameTitle') }} initial={profile.name} submitLabel={tCommon('save')} onSubmit={name => hold(() => onRename(profile, name))} onClose={close} />}</DialogContent>
        </Dialog>
    )
}

type NameFormProps = { header: ComponentProps<typeof DialogHeaderBar>; initial?: string; submitLabel: string; onSubmit: (name: string) => Promise<ConsoleResult>; onClose: () => void; children?: ReactNode }

// It stays open on a refusal, which is about the name most of the time.
function NameForm({ header, initial = '', submitLabel, onSubmit, onClose, children }: NameFormProps) {
    const t = useTranslations('organization.access')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const [name, setName] = useState(initial)
    const [error, setError] = useState<string>()
    const [sending, setSending] = useState(false)
    const ready = name.trim().length > 0

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (!ready || sending) return
        setSending(true)
        setError(undefined)
        const result = await onSubmit(name.trim())
        setSending(false)
        if (result.ok) onClose()
        else setError(errorText(result))
    }

    return (
        <form onSubmit={submit} className="contents">
            <DialogHeaderBar {...header} />
            <div className="space-y-5">
                <Field label={t('name')} htmlFor="access-profile-name" error={error}>
                    <Input id="access-profile-name" autoFocus required maxLength={ACCESS_PROFILE_NAME_MAX} placeholder={t('namePlaceholder')} value={name} onChange={event => setName(event.target.value)} />
                </Field>
                {children}
            </div>
            <DialogFooter>
                <Button type="button" variant="outline" disabled={sending} onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button type="submit" loading={sending} disabled={!ready}>
                    {submitLabel}
                </Button>
            </DialogFooter>
        </form>
    )
}
