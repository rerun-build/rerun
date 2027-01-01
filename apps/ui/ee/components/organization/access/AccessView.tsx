'use client'

import { track } from '@rerun/analytics/client'
import { ACCESS_PROFILE_NAME_MAX, WORKSPACE_FEATURE_GROUPS, type AccessProfile, type WorkspaceFeatures } from '@rerun/contracts'
import { UnsavedChangesBar } from '@rerun/ui/forms'
import { MOTION, SLIDE } from '@rerun/ui/motion'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import type { ConsoleAccess } from '@/ee/services/organization-access-profiles.service'
import { PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import { freeCopyName } from '../page/copy-name'
import { UsesBand } from '../page/UsesBand'
import { Section } from '../parts'
import type { ConsoleResult, WriteBlock } from '../types'
import { useUnsavedGuard } from '../useUnsavedGuard'
import { ClientChips } from './ClientChips'
import { ClientsDialog } from './ClientsDialog'
import { CrewLooks } from './crew'
import { FEATURE_ICONS } from './features'
import { NewProfileDialog, RenameProfileDialog } from './ProfileDialogs'
import { ProfileList } from './ProfileList'
import { ProfilePanel } from './ProfilePanel'
import type { AccessClient, CreateProfile } from './profiles'
import { useDrafts } from './useDrafts'

type AccessViewProps = {
    access: ConsoleAccess
    clients: AccessClient[]
    // The agency's own, for the band.
    color: string | null
    block: WriteBlock | null
    onCreate: CreateProfile
    onSave: (profile: AccessProfile, features: WorkspaceFeatures) => Promise<ConsoleResult>
    onRename: (profile: AccessProfile, name: string) => Promise<ConsoleResult>
    onAssign: (profile: AccessProfile, workspaceIds: number[]) => Promise<ConsoleResult>
    onMakeDefault: (profile: AccessProfile) => void
    onDelete: (profile: AccessProfile) => void
}

type Asking = { about: 'clients' | 'rename' | 'delete'; id: string }

// The access profiles of the agency. One opens beside the list, which narrows to a column, or under it where there is
// no room for two.
export function AccessView({ access, clients, color, block, onCreate, onSave, onRename, onAssign, onMakeDefault, onDelete }: AccessViewProps) {
    const t = useTranslations('organization.access')
    const held = useHeldBy(block)
    const { profiles, custom } = access
    const drafts = useDrafts(profiles, onSave)
    const guard = useUnsavedGuard(drafts.dirty)
    const [openId, setOpenId] = useState<string | null>(null)
    const [direction, setDirection] = useState(0)
    const [creating, setCreating] = useState(false)
    const [asking, setAsking] = useState<Asking | null>(null)

    const placeOf = (id: string | null) => profiles.findIndex(profile => profile.id === id)
    const open = profiles.find(profile => profile.id === openId)
    const asked = (about: Asking['about']) => (asking?.about === about ? (profiles.find(profile => profile.id === asking.id) ?? null) : null)
    const ask = (about: Asking['about']) => (profile: AccessProfile) => setAsking({ about, id: profile.id })
    const answered = () => setAsking(null)
    const deleting = asked('delete')

    const pick = (id: string) => {
        setDirection(open ? Math.sign(placeOf(id) - placeOf(open.id)) : 0)
        setOpenId(open?.id === id ? null : id)
    }

    const duplicate = async (profile: AccessProfile) => {
        const name = freeCopyName(
            profile.name,
            profiles.map(other => other.name),
            ACCESS_PROFILE_NAME_MAX,
            (original, count) => t('copyName', { name: original, count }),
        )
        const result = await onCreate({ name, features: profile.settings.features, from: 'copy' })
        if (result.ok) setOpenId(result.profile.id)
    }

    const remove = (profile: AccessProfile) => {
        if (profile.workspaceIds.length === 0) return ask('delete')(profile)
        track('client_profile_delete_blocked', { kind: 'access' })
        toast.error(t('deleteBlocked'))
    }

    const actions = { onClients: ask('clients'), onRename: ask('rename'), onDuplicate: (profile: AccessProfile) => void duplicate(profile), onMakeDefault, onDelete: remove }
    const list = { profiles, clients, drafts, openId: open?.id, onPick: pick }
    const onTheirOwn = clients.filter(client => custom.some(own => own.workspaceId === client.id))

    return (
        <ConsolePage
            title={t('title')}
            lead={t('lead')}
            aside={
                <Button onClick={held.guard(() => setCreating(true))} className="max-sm:w-full">
                    <PlusIcon />
                    {t('newProfile')}
                </Button>
            }
            footer={<UnsavedChangesBar dirty={drafts.dirty} saving={drafts.saving} error={drafts.error} onSave={() => void drafts.save()} onDiscard={drafts.discard} />}
        >
            <AccessBand color={color} />
            <CrewLooks>
                <LayoutGroup>
                    <div className={cn('grid grid-cols-[minmax(0,1fr)] items-start gap-6', open && 'lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] lg:gap-8')}>
                        <div className={cn(open && 'lg:sticky lg:top-4')}>
                            {open && (
                                <div className="max-lg:hidden">
                                    <ProfileList {...list} layout="column" />
                                </div>
                            )}
                            <div className={cn(open && 'lg:hidden')}>
                                <ProfileList {...list} layout={open ? 'row' : 'list'} />
                            </div>
                        </div>
                        <AnimatePresence initial={false}>
                            {open && (
                                <motion.div key="open" {...MOTION.unfoldSide} className="min-w-0">
                                    <AnimatePresence mode="wait" initial={false} custom={direction}>
                                        <motion.div key={open.id} {...SLIDE} custom={direction} role="tabpanel" aria-label={open.name} className="flex flex-col gap-6">
                                            <ProfilePanel profile={open} clients={clients} drafts={drafts} held={held} actions={actions} onClose={() => setOpenId(null)} />
                                        </motion.div>
                                    </AnimatePresence>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                </LayoutGroup>
            </CrewLooks>
            {onTheirOwn.length > 0 && (
                <Section title={t('custom.title')} meta={onTheirOwn.length} description={t('custom.line')}>
                    <ClientChips clients={onTheirOwn} linked />
                </Section>
            )}
            <NewProfileDialog open={creating} onOpenChange={setCreating} onCreate={onCreate} onCreated={profile => setOpenId(profile.id)} />
            <RenameProfileDialog profile={asked('rename')} onClose={answered} onRename={onRename} />
            <ClientsDialog profile={asked('clients')} access={access} clients={clients} onAssign={onAssign} onClose={answered} />
            <ConfirmDialog open={!!deleting} onOpenChange={next => !next && answered()} title={t('deleteConfirm.title', { name: deleting?.name ?? '' })} description={t('deleteConfirm.description')} confirmLabel={t('delete')} onConfirm={() => deleting && onDelete(deleting)} />
            <ConfirmDialog open={guard.asking} onOpenChange={next => !next && guard.stay()} title={t('leave.title')} description={t('leave.description')} confirmLabel={t('leave.confirm')} cancelLabel={t('leave.stay')} onConfirm={guard.leave} />
        </ConsolePage>
    )
}

function AccessBand({ color }: { color: string | null }) {
    const t = useTranslations('organization.access')
    const uses = (Object.keys(WORKSPACE_FEATURE_GROUPS) as (keyof typeof WORKSPACE_FEATURE_GROUPS)[]).map(group => {
        const parts = WORKSPACE_FEATURE_GROUPS[group].map(feature => ({ name: t(`features.${feature}.label`), icon: FEATURE_ICONS[feature] }))
        return { id: group, title: t(`groups.${group}`), line: t('band.switches', { count: parts.length }), covers: parts.map(part => part.name), marks: parts }
    })
    return <UsesBand title={t('band.title')} lead={t('band.line')} color={color} uses={uses} />
}
