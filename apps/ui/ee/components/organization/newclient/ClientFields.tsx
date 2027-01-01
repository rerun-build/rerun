'use client'

import { InfoHint } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { OPTION_LIST_CLASS, OptionWithDescription } from '@/components/dialogs/AccessLevelOption'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PlusIcon, UploadIcon, UserCogIcon, XIcon } from '@/lib/icons'
import { WORKSPACE_NAME_MAX } from '@/lib/naming/workspace-name'
import { LOGO_ACCEPT, LOGO_MAX_BYTES } from '@/lib/workspace/logo-input'

import { canInviteMore, inviteProblems, logoProblem, withInvite, withoutInvite, type ClientDraft, type InviteRole, type InviteRow } from './draft'

export type DraftProps = { draft: ClientDraft; onChange: (change: Partial<ClientDraft>) => void }

// `checked`: once Next was pressed, each field says what it misses.
export function ClientFields({ draft, checked, onChange }: DraftProps & { checked: boolean }) {
    const t = useTranslations('organization.newClient.client')
    const [refused, setRefused] = useState<'type' | 'tooLarge' | null>(null)
    const pickLogo = (file: File | undefined) => {
        if (!file) return
        const problem = logoProblem(file)
        setRefused(problem)
        if (problem) return
        if (draft.logo?.file) URL.revokeObjectURL(draft.logo.url)
        onChange({ logo: { url: URL.createObjectURL(file), file } })
    }
    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
                <div className="flex items-start gap-4">
                    <FileDropzone onFiles={files => pickLogo(files[0])} accept={LOGO_ACCEPT} overlayLabel="" className="shrink-0">
                        {({ inputId }) => (
                            <label htmlFor={inputId} aria-label={t('logo')} className="group relative block size-16 cursor-pointer">
                                {draft.logo ? <img src={draft.logo.url} alt="" className="size-full rounded-2xl bg-muted object-cover" /> : <span className="block size-full rounded-2xl bg-muted" />}
                                <span className="absolute -end-1 -bottom-1 flex size-6 items-center justify-center rounded-full border bg-background shadow-sm transition-colors duration-(--motion-fast) ease-standard group-hover:bg-muted">
                                    <UploadIcon className="size-3.5" />
                                </span>
                            </label>
                        )}
                    </FileDropzone>
                    <div className="min-w-0 flex-1">
                        <Field label={t('name')} htmlFor="new-client-name" error={checked && !draft.name.trim() ? t('nameMissing') : undefined}>
                            <Input id="new-client-name" autoComplete="off" maxLength={WORKSPACE_NAME_MAX} placeholder={t('namePlaceholder')} value={draft.name} onChange={event => onChange({ name: event.target.value })} />
                        </Field>
                    </div>
                </div>
                {refused && (
                    <p role="alert" className="text-xs text-destructive">
                        {refused === 'type' ? t('logoType') : t('logoTooLarge', { max: LOGO_MAX_BYTES / (1024 * 1024) })}
                    </p>
                )}
            </div>
            <InviteRows rows={draft.invites} checked={checked} onChange={invites => onChange({ invites })} />
        </div>
    )
}

function InviteRows({ rows, checked, onChange }: { rows: InviteRow[]; checked: boolean; onChange: (rows: InviteRow[]) => void }) {
    const t = useTranslations('organization.newClient.invites')
    const problems = inviteProblems(rows)
    const update = (id: number, change: Partial<InviteRow>) => onChange(rows.map(row => (row.id === id ? { ...row, ...change } : row)))
    const empty = rows.every(row => !row.email.trim())
    return (
        <div role="group" aria-label={t('label')} className="flex flex-col gap-2">
            <div className="flex items-center gap-1">
                <span className="text-sm font-medium">{t('label')}</span>
                <InfoHint about={t('label')}>{t('info')}</InfoHint>
            </div>
            <AnimatePresence initial={false}>
                {rows.map((row, index) => {
                    const problem = checked ? problems.get(row.id) : undefined
                    const email = row.email.trim()
                    return (
                        <motion.div key={row.id} {...MOTION.collapse} className="-mx-1 overflow-hidden px-1">
                            <div className="flex flex-col gap-1 py-0.5">
                                <div className="flex items-center gap-2">
                                    <Input
                                        id={`new-client-email-${index + 1}`}
                                        type="email"
                                        autoComplete="off"
                                        aria-label={t('placeholder')}
                                        aria-invalid={problem ? true : undefined}
                                        placeholder={t('placeholder')}
                                        value={row.email}
                                        autoFocus={index > 0 && !row.email}
                                        onChange={event => update(row.id, { email: event.target.value })}
                                        className="min-w-0 flex-1"
                                    />
                                    <RoleSelect value={row.role} onChange={role => update(row.id, { role })} />
                                    {(rows.length > 1 || email) && (
                                        <Button type="button" variant="ghost" size="icon-sm" aria-label={email ? t('remove', { email }) : t('removeRow')} className="shrink-0 text-muted-foreground" onClick={() => onChange(withoutInvite(rows, row.id))}>
                                            <XIcon />
                                        </Button>
                                    )}
                                </div>
                                {problem && <p className="text-xs text-destructive">{t(problem)}</p>}
                            </div>
                        </motion.div>
                    )
                })}
            </AnimatePresence>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
                {canInviteMore(rows) && (
                    <Button type="button" variant="outline" size="xs" onClick={() => onChange(withInvite(rows))}>
                        <PlusIcon />
                        {t('add')}
                    </Button>
                )}
                {empty && <p className="text-xs text-muted-foreground">{t('empty')}</p>}
            </div>
        </div>
    )
}

const ROLES = ['admin', 'member'] as const satisfies readonly InviteRole[]

function RoleSelect({ value, onChange }: { value: InviteRole; onChange: (role: InviteRole) => void }) {
    const t = useTranslations('organization.newClient.invites')
    return (
        <Select value={value} onValueChange={next => onChange(next as InviteRole)}>
            <SelectTrigger aria-label={t('role')} className="w-28 shrink-0 px-2.5 sm:w-32">
                <span className="flex min-w-0 items-center gap-1.5">
                    <UserCogIcon className="size-3.5 shrink-0 opacity-60" />
                    <SelectValue>{t(`${value}.name`)}</SelectValue>
                </span>
            </SelectTrigger>
            <SelectContent position="popper" align="end" className={OPTION_LIST_CLASS}>
                {ROLES.map(role => (
                    <SelectItem key={role} value={role}>
                        <OptionWithDescription label={t(`${role}.name`)} description={t(`${role}.line`)} />
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    )
}
