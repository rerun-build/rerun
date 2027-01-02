'use client'

import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import type { ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import { EyeIcon } from '@/lib/icons'

import { ProfileView } from './ProfileView'

// The profile as a client sees it, in a window over the one being edited.
export function ProfilePreview({ profile, live, startsOpen = false }: { profile: ExpertProfile; live: boolean; startsOpen?: boolean }) {
    const t = useTranslations('organization.expert')
    const [open, setOpen] = useState(startsOpen)
    return (
        <>
            <Button variant="outline" className="max-sm:w-full" onClick={() => setOpen(true)}>
                <EyeIcon />
                {t('mode.preview')}
            </Button>
            <Dialog open={open} onOpenChange={setOpen}>
                <PanelDialogContent className="sm:h-[min(56rem,90dvh)] sm:max-w-5xl">
                    <DialogHeaderBar icon={EyeIcon} title={t('mode.preview')} description={t('preview.line')} />
                    <ScrollFade className="min-h-0 flex-1" contentClassName="p-4">
                        <ProfileView profile={profile} live={live} />
                    </ScrollFade>
                </PanelDialogContent>
            </Dialog>
        </>
    )
}
