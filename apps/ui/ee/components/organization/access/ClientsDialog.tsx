'use client'

import type { AccessProfile } from '@rerun/contracts'
import { formatList } from '@rerun/i18n/format'
import { MOTION } from '@rerun/ui/motion'
import { PanelList, PanelRow, ScrollFade } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogFooter } from '@/components/ui/dialog'
import type { ConsoleAccess } from '@/ee/services/organization-access-profiles.service'
import { useErrorText } from '@/hooks/useErrorText'
import { TriangleAlertIcon, UsersIcon } from '@/lib/icons'

import { SquareLogo } from '../SquareLogo'
import type { ConsoleResult } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'
import { lostParts } from './features'
import { featuresOf, type AccessClient } from './profiles'

type AssignClients = (profile: AccessProfile, workspaceIds: number[]) => Promise<ConsoleResult>

type ClientsProps = { access: ConsoleAccess; clients: AccessClient[]; onAssign: AssignClients }

export function ClientsDialog({ profile, onClose, ...form }: ClientsProps & { profile: AccessProfile | null; onClose: () => void }) {
    const { hold, close, onOpenChange } = useHeldDialog(open => !open && onClose())
    return (
        <Dialog open={!!profile} onOpenChange={onOpenChange}>
            <PanelDialogContent className="sm:max-w-lg">{profile && <ClientsForm key={profile.id} {...form} profile={profile} hold={hold} onClose={close} />}</PanelDialogContent>
        </Dialog>
    )
}

// The clients already on it stay ticked: one leaves a profile by moving onto another.
function ClientsForm({ access, clients, onAssign, profile, hold, onClose }: ClientsProps & { profile: AccessProfile; hold: Hold; onClose: () => void }) {
    const t = useTranslations('organization.access')
    const tCommon = useTranslations('common')
    const locale = useLocale()
    const errorText = useErrorText()
    const [picked, setPicked] = useState<number[]>([])
    const [sending, setSending] = useState(false)
    const toggle = (id: number) => setPicked(current => (current.includes(id) ? current.filter(other => other !== id) : [...current, id]))

    const lost = lostParts(profile.settings.features, picked.flatMap(id => featuresOf(access, id) ?? [])).map(part => t(part === 'coworkerConfig' ? 'coworkerConfig.label' : `features.${part}.label`))
    const standingOf = (id: number) => {
        if (profile.workspaceIds.includes(id)) return t('clients.here')
        const current = access.profiles.find(other => other.workspaceIds.includes(id))
        return current ? t('clients.now', { name: current.name }) : t('clients.own')
    }

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (sending) return
        if (picked.length === 0) {
            toast.info(t('clients.none'))
            return onClose()
        }
        setSending(true)
        const result = await hold(() => onAssign(profile, picked))
        setSending(false)
        if (result.ok) onClose()
        else toast.error(errorText(result))
    }

    return (
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <DialogHeaderBar icon={UsersIcon} title={t('clients.title', { name: profile.name })} description={t('clients.line')} />
            <ScrollFade className="min-h-0 flex-1" contentClassName="p-4">
                {clients.length === 0 && <p className="text-sm text-muted-foreground">{t('clientCount', { count: 0 })}</p>}
                <PanelList>
                    {clients.map(client => {
                        const fixed = profile.workspaceIds.includes(client.id)
                        return (
                            <PanelRow
                                key={client.id}
                                leading={<SquareLogo name={client.name} iconUrl={client.iconUrl} className="size-8" />}
                                title={client.name}
                                description={standingOf(client.id)}
                                onClick={fixed || sending ? undefined : () => toggle(client.id)}
                                actions={
                                    // In a form, a box ticked from outside clicks its hidden input, which the row would take for a click of its own.
                                    <span className="contents" onClick={event => event.stopPropagation()}>
                                        <Checkbox size="sm" checked={fixed || picked.includes(client.id)} disabled={fixed || sending} aria-label={client.name} onCheckedChange={() => toggle(client.id)} />
                                    </span>
                                }
                            />
                        )
                    })}
                </PanelList>
            </ScrollFade>
            <AnimatePresence initial={false}>
                {lost.length > 0 && (
                    <motion.p key="lost" {...MOTION.collapse} role="status" className="overflow-hidden text-xs text-pretty text-warning">
                        <span className="flex items-start gap-2 px-4 pb-3">
                            <TriangleAlertIcon className="mt-px size-3.5 shrink-0" />
                            {t('clients.warning', { parts: formatList(lost, locale) })}
                        </span>
                    </motion.p>
                )}
            </AnimatePresence>
            <DialogFooter className="mx-0 mb-0 shrink-0">
                <Button type="button" variant="outline" disabled={sending} onClick={onClose}>
                    {tCommon('cancel')}
                </Button>
                <Button type="submit" loading={sending}>
                    {tCommon('save')}
                </Button>
            </DialogFooter>
        </form>
    )
}
