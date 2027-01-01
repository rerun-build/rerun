'use client'

import { track } from '@rerun/analytics/client'
import type { ExpertProject } from '@rerun/ui/experts/profile'
import { MOTION } from '@rerun/ui/motion'
import { Segmented } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { loadOrganizationExpertAction, saveOrganizationExpertAction, submitOrganizationExpertAction, takeOrganizationExpertOffAction } from '@/ee/actions/organization-expert.actions'
import { CONSOLE_GETTING_STARTED } from '@/ee/lib/organizations/console-routes'
import { expertListingOf, missingExpertDetails, type ExpertPlan, type ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import type { ExpertPatch } from '@/ee/services/organization-expert.service'
import { EyeIcon, PencilIcon, type LucideIcon } from '@/lib/icons'

import { useConsole } from '../ConsoleProvider'
import { useWriteGuard } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import { useConsoleChange } from '../useConsoleChange'
import { useConsoleData } from '../useConsoleData'
import { PreviewBar } from './PreviewBar'
import { ProfileView } from './ProfileView'
import { SectionDialog, type OpenSection } from './SectionDialog'
import { SECTION_OF_DETAIL, type ExpertSection } from './sections'
import { StrengthCard } from './StrengthCard'

type Mode = 'edit' | 'preview'

const submittedToast = (plan: ExpertPlan) => {
    if (plan === 'paid') return 'toast.submittedLive'
    return plan === 'none' || plan === 'trial' ? 'toast.submittedWaiting' : 'toast.submitted'
}

// The profile as the Experts page shows it, each section with the pencil that opens its window. What a window saves is
// kept at once; the page of the site shows it from the day it is submitted under a paid plan.
export function ExpertScreen({ initial, from }: { initial: { expert: ExpertProfile }; from?: string }) {
    const t = useTranslations('organization.expert')
    const { viewer } = useConsole()
    const { guard } = useWriteGuard('owner')
    const { data, reload } = useConsoleData(initial, loadOrganizationExpertAction)
    const { pending, run, submit } = useConsoleChange<'submit' | 'takeOff'>(reload)
    const [mode, setMode] = useState<Mode>('edit')
    const [opened, setOpened] = useState<OpenSection | null>(null)
    const [open, setOpen] = useState(false)
    const [confirming, setConfirming] = useState(false)

    const profile = data.expert
    const listing = expertListingOf(profile)
    const missing = missingExpertDetails(profile).length
    const editable = listing !== 'declined'

    const viewed = useRef({ listing, missing, from })
    useEffect(() => track('expert_profile_viewed', viewed.current), [])

    const openSection = (section: ExpertSection, project: ExpertProject | null = null) =>
        guard(() => {
            setOpened(last => ({ visit: (last?.visit ?? 0) + 1, section, project }))
            setOpen(true)
        })

    const save = async (section: ExpertSection, patch: ExpertPatch) => {
        const result = await submit(() => saveOrganizationExpertAction(patch))
        if (result.ok) {
            track('expert_profile_section_saved', { section })
            toast.success(t(listing === 'live' ? 'toast.savedLive' : 'toast.savedHidden'))
        }
        return result
    }

    const send = guard(() => {
        void run('submit', submitOrganizationExpertAction, {
            done: () => {
                track('expert_profile_submitted', { plan: profile.plan })
                toast.success(t(submittedToast(profile.plan)))
            },
        })
    })

    const takeOff = () => {
        void run('takeOff', takeOrganizationExpertOffAction, {
            done: () => {
                track('expert_profile_taken_off', {})
                toast.success(t('toast.takenOff'))
            },
        }).then(() => setConfirming(false))
    }

    const modes = (
        <Segmented
            label={t('mode.label')}
            options={[
                { value: 'edit', label: t('mode.edit'), content: <ModeLabel icon={PencilIcon} label={t('mode.edit')} /> },
                { value: 'preview', label: t('mode.preview'), content: <ModeLabel icon={EyeIcon} label={t('mode.preview')} /> },
            ]}
            value={mode}
            onChange={setMode}
            className="w-full sm:w-auto"
        />
    )

    return (
        <ConsolePage title={t('title')} lead={<p className="max-w-2xl">{t('lead')}</p>} back={{ label: t('back'), href: CONSOLE_GETTING_STARTED, always: true }} aside={editable && modes}>
            <AnimatePresence mode="wait" initial={false}>
                <motion.div key={mode} {...MOTION.fade} className="-mt-4 flex flex-col gap-6">
                    {mode === 'edit' ? (
                        <StrengthCard profile={profile} email={viewer.email} submitting={pending === 'submit'} onSubmit={send} onTakeOff={guard(() => setConfirming(true))} fill={detail => openSection(SECTION_OF_DETAIL[detail])} />
                    ) : (
                        <PreviewBar listing={listing} submitting={pending === 'submit'} onSubmit={send} onBack={() => setMode('edit')} />
                    )}
                    <ProfileView profile={profile} live={listing === 'live'} edit={editable && mode === 'edit' ? { section: openSection, project: project => openSection('project', project) } : undefined} />
                </motion.div>
            </AnimatePresence>
            <SectionDialog open={open} opened={opened} profile={profile} onOpenChange={setOpen} onSave={save} />
            <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={t('takeOff.title')} description={t('takeOff.description')} confirmLabel={t('takeOff.confirm')} pending={pending === 'takeOff'} onConfirm={takeOff} />
        </ConsolePage>
    )
}

function ModeLabel({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
    return (
        <span className="flex items-center justify-center gap-1.5 px-1">
            <Icon className="size-3.5" />
            {label}
        </span>
    )
}
