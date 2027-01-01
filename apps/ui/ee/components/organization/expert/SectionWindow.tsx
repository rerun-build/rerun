'use client'

import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { FormEvent, ReactNode } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { DialogContent, DialogFooter } from '@/components/ui/dialog'
import type { ExpertProfile } from '@/ee/lib/organizations/expert-profile'
import type { ExpertPatch } from '@/ee/services/organization-expert.service'
import type { LucideIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

// What each window is handed: the profile it opens on, and how what it sets is saved.
export type SectionProps = { profile: ExpertProfile; saving: boolean; error: string | null; save: (patch: ExpertPatch) => void; close: () => void }

type SectionWindowProps = Pick<SectionProps, 'saving' | 'error' | 'close'> & {
    icon: LucideIcon
    title: string
    description: string
    wide?: boolean
    // False while what is typed cannot be saved.
    ready?: boolean
    onSubmit: () => void
    remove?: { label: string; onClick: () => void } | null
    children: ReactNode
}

export function SectionWindow({ icon, title, description, wide, ready = true, saving, error, close, onSubmit, remove, children }: SectionWindowProps) {
    const t = useTranslations('common')
    const submit = (event: FormEvent) => {
        event.preventDefault()
        if (ready && !saving) onSubmit()
    }
    return (
        <DialogContent className={cn('sm:max-h-[calc(100dvh-2rem)] sm:grid-rows-[auto_minmax(0,1fr)_auto]', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
            <form onSubmit={submit} className="contents">
                <DialogHeaderBar icon={icon} title={title} description={description} />
                <ScrollFade className="-mx-4 min-h-0" contentClassName="space-y-5 px-4 py-1">
                    {children}
                    {error && (
                        <p role="alert" className="text-sm text-pretty text-destructive">
                            {error}
                        </p>
                    )}
                </ScrollFade>
                <DialogFooter className="flex-wrap">
                    {remove && (
                        <Button type="button" variant="ghost" className="text-destructive hover:text-destructive sm:me-auto" disabled={saving} onClick={remove.onClick}>
                            {remove.label}
                        </Button>
                    )}
                    <Button type="button" variant="outline" disabled={saving} onClick={close}>
                        {t('cancel')}
                    </Button>
                    <Button type="submit" loading={saving} disabled={!ready}>
                        {t('save')}
                    </Button>
                </DialogFooter>
            </form>
        </DialogContent>
    )
}
