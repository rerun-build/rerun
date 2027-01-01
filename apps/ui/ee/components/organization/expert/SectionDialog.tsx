'use client'

import type { ExpertProject } from '@rerun/ui/experts/profile'
import { useState, type ComponentType } from 'react'

import { Dialog } from '@/components/ui/dialog'
import type { ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import type { ExpertPatch } from '@/ee/services/organization-expert.service'
import { useErrorText } from '@/hooks/useErrorText'

import type { ConsoleResult } from '../types'
import { useHeldDialog, type Hold } from '../useHeldDialog'
import { AboutWindow, SkillsWindow, TermsWindow } from './DetailWindows'
import { IntroWindow } from './IntroWindow'
import { LinksWindow } from './LinksWindow'
import { CoverWindow, ProjectWindow, VideoWindow } from './MediaWindows'
import type { ExpertSection } from './sections'
import type { SectionProps } from './SectionWindow'

const WINDOWS: Record<Exclude<ExpertSection, 'project'>, ComponentType<SectionProps>> = { intro: IntroWindow, cover: CoverWindow, video: VideoWindow, about: AboutWindow, skills: SkillsWindow, links: LinksWindow, terms: TermsWindow }

// `visit` changes each time a window opens, so it starts from the profile as it is then.
export type OpenSection = { visit: number; section: ExpertSection; project: ExpertProject | null }

type SectionDialogProps = { open: boolean; opened: OpenSection | null; profile: ExpertProfile; onOpenChange: (open: boolean) => void; onSave: (section: ExpertSection, patch: ExpertPatch) => Promise<ConsoleResult> }

export function SectionDialog({ open, opened, profile, onOpenChange, onSave }: SectionDialogProps) {
    const dialog = useHeldDialog(onOpenChange)
    return (
        <Dialog open={open} onOpenChange={dialog.onOpenChange}>
            {opened && <SectionBody key={opened.visit} opened={opened} profile={profile} hold={dialog.hold} close={dialog.close} onSave={onSave} />}
        </Dialog>
    )
}

function SectionBody({ opened: { section, project }, profile, hold, close, onSave }: Pick<SectionDialogProps, 'profile' | 'onSave'> & { opened: OpenSection; hold: Hold; close: () => void }) {
    const errorText = useErrorText()
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const save = async (patch: ExpertPatch) => {
        setSaving(true)
        setError(null)
        const result = await hold(() => onSave(section, patch))
        setSaving(false)
        if (result.ok) close()
        else setError(errorText(result))
    }
    const shared: SectionProps = { profile, saving, error, close, save: patch => void save(patch) }
    if (section === 'project') return <ProjectWindow {...shared} project={project} />
    const Window = WINDOWS[section]
    return <Window {...shared} />
}
