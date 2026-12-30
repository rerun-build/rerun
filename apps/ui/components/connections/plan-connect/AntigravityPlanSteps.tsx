'use client'

import { Appear } from '@rerun/ui/motion'
import { useTranslations } from 'next-intl'

import type { AntigravitySignIn } from '@/components/connections/use-antigravity-sign-in'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ProviderIcon } from '@/lib/engine/provider-icons'

import { AntigravityRiskAlert } from './AntigravityRisk'
import { CodeInput } from './CodeInput'
import { ForemanTrack, type TrackStep } from './ForemanTrack'

// The person signs in on Google's page, opened from here, and pastes back the code Google shows. A link
// lives ten minutes on the machine: past that, or after a refused code, the first step makes a new one.
export function AntigravityPlanSteps({ auth, lastStep, onUseKey }: { auth: AntigravitySignIn; lastStep: (linked: boolean) => TrackStep; onUseKey?: () => void }) {
    const t = useTranslations('connections.antigravity')
    const { phase } = auth
    const opened = phase === 'waiting' || phase === 'checking' || phase === 'connected'
    const busy = phase === 'checking'
    const linked = phase === 'connected'
    const last = lastStep(linked)

    const track = (
        <ForemanTrack
            at={linked ? 2 : opened ? 1 : 0}
            done={linked ? 3 : opened ? 1 : 0}
            orb={busy ? 'thinking' : linked ? 'speaking' : 'listening'}
            remark={linked ? (last.remark ?? t('remarks.connected')) : t(`remarks.${phase}`)}
            thinking={busy}
            steps={[
                {
                    title: t('signInStep'),
                    body: (
                        <TooltipDisabledReason reason={auth.opening ? t('opening') : undefined}>
                            <Button type="button" variant={opened ? 'outline' : 'default'} onClick={auth.start} disabled={busy || linked || auth.opening} className="gap-1.5">
                                <ProviderIcon provider="google" className="size-3.5" />
                                {phase === 'expired' ? t('newLink') : opened ? t('openAgain') : t('open')}
                            </Button>
                        </TooltipDisabledReason>
                    ),
                },
                {
                    title: t('pasteStep'),
                    body: <CodeInput flow={{ ...auth, phase: phase === 'expired' ? 'idle' : phase }} copy={{ placeholder: t('codePlaceholder'), checking: t('checkingCode'), accepted: t('codeAccepted'), paste: t('paste'), pasteHint: t('pasteHint') }} lockedReason={opened ? undefined : t('signInStep')} />,
                },
                last,
            ]}
        />
    )

    return (
        <>
            <Appear preset="collapse" show={!opened} initial={false}>
                <div className="pb-4">
                    <AntigravityRiskAlert onUseKey={onUseKey} />
                </div>
            </Appear>
            {track}
        </>
    )
}
