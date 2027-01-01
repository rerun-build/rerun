'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { LinkIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'

type MicrosoftStatus = 'new' | 'waitingAdmin' | 'connected' | 'expired'

// The organization's Microsoft 365: a Teams admin signs in once, then coworkers come and go from Rerun.
export type MicrosoftAccount = { status: MicrosoftStatus; organization: string | null; adminLink: string }

export function MicrosoftSignInButton({ microsoft, onSignIn }: { microsoft: MicrosoftAccount; onSignIn: () => void }) {
    const t = useTranslations('dialogs.teams')
    return (
        <Button size="sm" onClick={onSignIn}>
            <ProviderIcon provider="microsoft" />
            {microsoft.status === 'expired' ? t('signInAgain') : t('signIn')}
        </Button>
    )
}

// Whoever sets Rerun up is often not the Teams admin: the same sign-in, sent to the person who is.
export function AdminLinkButton({ microsoft, onCopied }: { microsoft: MicrosoftAccount; onCopied: () => void }) {
    const t = useTranslations('dialogs.teams')
    const { copied, copy } = useCopy()
    const copyLink = async () => {
        if (await copy(microsoft.adminLink)) onCopied()
    }
    return (
        <Button size="sm" variant="ghost" onClick={() => void copyLink()}>
            {copied ? <GlassStatus size="xs" animated /> : <LinkIcon />}
            {t('adminLink')}
        </Button>
    )
}
