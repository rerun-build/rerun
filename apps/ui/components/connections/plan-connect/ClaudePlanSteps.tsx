'use client'

import { useTranslations } from 'next-intl'

import type { ClaudeOAuth } from '@/components/connections/use-claude-oauth'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ProviderIcon } from '@/lib/engine/provider-icons'

import { ForemanTrack, type TrackStep } from './ForemanTrack'
import { CodeInput } from './CodeInput'

export function ClaudePlanSteps({ oauth, lastStep }: { oauth: ClaudeOAuth; lastStep: (linked: boolean) => TrackStep }) {
    const t = useTranslations('connections.claude')
    const { phase } = oauth
    const opened = phase !== 'idle'
    const busy = phase === 'checking'
    const linked = phase === 'connected'
    const last = lastStep(linked)

    return (
        <ForemanTrack
            at={linked ? 2 : opened ? 1 : 0}
            done={linked ? 3 : opened ? 1 : 0}
            orb={busy ? 'thinking' : linked ? 'speaking' : 'listening'}
            remark={linked ? (last.remark ?? t('remarks.connected')) : t(`remarks.${phase}`)}
            thinking={busy}
            steps={[
                {
                    title: t('approveStep'),
                    body: (
                        <TooltipDisabledReason reason={oauth.opening ? t('opening') : undefined}>
                            <Button type="button" variant={opened ? 'outline' : 'default'} onClick={oauth.start} disabled={busy || linked || oauth.opening} className="gap-1.5">
                                <ProviderIcon provider="claude" className="size-3.5" />
                                {opened ? t('openAgain') : t('open')}
                            </Button>
                        </TooltipDisabledReason>
                    ),
                },
                {
                    title: t('pasteStep'),
                    // A `claude setup-token` token typed or pasted by hand waits for Enter or a blur.
                    body: <CodeInput flow={oauth} copy={{ placeholder: t('codePlaceholder'), checking: t('checkingCode'), accepted: t('codeAccepted'), paste: t('paste'), pasteHint: t('pasteHint') }} keepsPaste={text => text.startsWith('sk-ant')} />,
                },
                last,
            ]}
        />
    )
}
