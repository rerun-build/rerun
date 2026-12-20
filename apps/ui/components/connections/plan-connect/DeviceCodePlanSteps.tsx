'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import type { DeviceCode, DeviceCodeSignIn } from '@/components/connections/use-device-code-sign-in'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { ProviderIcon } from '@/lib/engine/provider-icons'
import { CopyIcon, ExternalLinkIcon } from '@/lib/icons'

import { ForemanTrack, type TrackStep } from './ForemanTrack'
import { StepError } from './step-bits'

// The plans whose sign-in is a code to approve on the provider's own page, with nothing to switch on
// first, unlike ChatGPT. The hub (Grok) or the machine (Kimi, Microsoft 365 Copilot) stores the connection
// once approved.
type DeviceCodeProvider = 'grok' | 'kimi' | 'microsoft'

type DeviceCodeAuth = DeviceCodeSignIn<DeviceCode>

// Two steps on the provider's side, then the caller's own: get a code, approve it on the provider's page.
export function DeviceCodePlanSteps({ provider, auth, lastStep }: { provider: DeviceCodeProvider; auth: DeviceCodeAuth; lastStep: (linked: boolean) => TrackStep }) {
    const t = useTranslations('connections')
    const { phase } = auth
    const linked = phase === 'connected'
    const waiting = phase === 'waiting'
    const last = lastStep(linked)

    return (
        <ForemanTrack
            at={linked ? 2 : waiting ? 1 : 0}
            done={linked ? 3 : waiting ? 1 : 0}
            orb={phase === 'starting' || waiting ? 'thinking' : linked ? 'speaking' : 'listening'}
            remark={(linked && last.remark) || t(`${provider}.remarks.${remarkFor(auth)}`)}
            thinking={phase === 'starting' || waiting}
            steps={[
                { title: t(`${provider}.codeStep`), body: <CodeStep provider={provider} auth={auth} /> },
                { title: t(`${provider}.approveStep`), body: waiting && auth.pending ? <p className="text-xs leading-relaxed text-muted-foreground">{t.rich(`${provider}.enterCode`, { link: chunks => <InlineLink href={auth.pending!.verificationUrl}>{chunks}</InlineLink> })}</p> : null },
                last,
            ]}
        />
    )
}

function remarkFor(auth: DeviceCodeAuth) {
    if (auth.phase === 'connected') return 'connected'
    if (auth.phase === 'starting') return 'starting'
    if (auth.phase === 'waiting') return 'waiting'
    if (auth.expired) return 'expired'
    return auth.error ? 'retry' : 'grabCode'
}

function CodeStep({ provider, auth }: { provider: DeviceCodeProvider; auth: DeviceCodeAuth }) {
    const t = useTranslations('connections')
    if (auth.phase === 'connected') return null
    const pending = auth.pending

    return (
        <div className="flex flex-col gap-2">
            {pending ? (
                <div className="flex items-center gap-2 rounded-lg bg-muted/60 p-1.5 ps-4">
                    <code dir="ltr" className="min-w-0 flex-1 truncate font-mono text-lg font-medium tracking-[0.2em]">
                        {pending.userCode}
                    </code>
                    <Button type="button" size="icon" variant="ghost" onClick={auth.copy} aria-label={t(`${provider}.copyCode`)}>
                        {auth.copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-4" />}
                    </Button>
                </div>
            ) : (
                <>
                    <TooltipDisabledReason reason={auth.opening && auth.phase !== 'starting' ? t(`${provider}.opening`) : undefined} className="self-start">
                        <Button type="button" onClick={auth.start} disabled={auth.phase === 'starting' || auth.opening} className="gap-1.5 self-start">
                            <ProviderIcon provider={provider} className="size-3.5" />
                            {auth.phase === 'starting' ? t(`${provider}.gettingCode`) : auth.expired || auth.error ? t(`${provider}.newCode`) : t(`${provider}.getCode`)}
                        </Button>
                    </TooltipDisabledReason>
                    <p className="text-xs leading-relaxed text-muted-foreground">{t(`${provider}.plans`)}</p>
                </>
            )}
            <StepError error={auth.error} />
        </div>
    )
}

function InlineLink({ href, children }: { href: string; children: ReactNode }) {
    return (
        <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 font-medium text-foreground underline-offset-2 hover:underline">
            {children}
            <ExternalLinkIcon className="size-3" />
        </a>
    )
}
