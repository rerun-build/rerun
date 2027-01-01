'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { TemplateLibraryDialog } from '@/components/templates/TemplateLibraryDialog'
import { Button } from '@/components/ui/button'
import { ReadError } from '@/components/ui/read-error'
import { useActionRead } from '@/hooks/useActionRead'
import { PlusIcon } from '@/lib/icons'
import { readFromHub } from '@/lib/reads/read-from-hub'
import type { LibraryTemplate } from '@/lib/templates/library'
import { SessionFixture, type SessionContextValue } from '@/supabase/session/SessionProvider'

import type { ConsoleTemplate } from '../types'

const nothing = async () => {}

// The library reads the workspace it installs in; the console is in none.
const NO_WORKSPACE: SessionContextValue = {
    user: null,
    workspace: null,
    workspaceAnswers: null,
    role: null,
    boxScope: null,
    workspaces: [],
    session: null,
    phoneStatus: null,
    phoneNumber: null,
    phonePromptDismissed: true,
    refreshPhoneStatus: nothing,
    loading: false,
    signOut: nothing,
    refreshWorkspace: nothing,
    refreshUser: nothing,
}

type RerunLibraryDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    templates: ConsoleTemplate[]
    adding: string | null
    onAdd: (template: LibraryTemplate) => void
    scratchLabel: string
    onScratch: () => void
}

// Rerun's templates, to copy among the organization's own: never straight into a client.
export function RerunLibraryDialog({ open, onOpenChange, templates, adding, onAdd, scratchLabel, onScratch }: RerunLibraryDialogProps) {
    const t = useTranslations('organization.templates.library')
    // Read once, the first time it opens.
    const [opened, setOpened] = useState(open)
    if (open && !opened) setOpened(true)
    const { data, error, retry } = useActionRead(opened ? 'rerun-library' : null, () => readFromHub('rerunLibrary'))
    const has = (template: LibraryTemplate) => templates.some(({ originTemplateId }) => originTemplateId === template.id)

    return (
        <SessionFixture value={NO_WORKSPACE}>
            <TemplateLibraryDialog
                open={open}
                onOpenChange={onOpenChange}
                onCreateFromScratch={onScratch}
                shelf={{
                    title: t('title'),
                    templates: data ?? null,
                    failure: error && !data ? <ReadError error={error} onRetry={retry} title={t('failed')} /> : undefined,
                    footer: template => <AddFooter has={has(template)} adding={adding === template.id} waiting={adding !== null} onAdd={() => onAdd(template)} />,
                    scratchLabel,
                }}
            />
        </SessionFixture>
    )
}

function AddFooter({ has, adding, waiting, onAdd }: { has: boolean; adding: boolean; waiting: boolean; onAdd: () => void }) {
    const t = useTranslations('organization.templates.library')
    return (
        <div className="border-t bg-muted/50 px-5 py-4 max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {has ? (
                <p role="status" className="flex h-9 items-center justify-center gap-2 text-sm font-medium">
                    <GlassStatus size="xs" animated />
                    {t('has')}
                </p>
            ) : (
                <Button className="w-full" loading={adding} disabled={waiting} onClick={onAdd}>
                    <PlusIcon />
                    {t('add')}
                </Button>
            )}
        </div>
    )
}
