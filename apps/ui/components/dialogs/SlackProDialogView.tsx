'use client'

import { useTranslations } from 'next-intl'
import type { AppConnectionView, AppsOverview } from '@/lib/apps/types'
import { SuccessScreen } from '@/components/apps/PaidAppViews'
import { SLACK_PRESENTATION, SlackAllowScreen, SlackPickScreen, SlackTokenScreen, type SlackCandidate } from '@/components/apps/SlackProViews'
import { PaidAppAccountsStep, PaidAppDialogFrame, isPaidAppIntro } from '@/components/dialogs/PaidAppDialogFrame'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

export type SlackProScreen =
    | { kind: 'accounts' }
    | { kind: 'token' }
    | { kind: 'pick' }
    | { kind: 'allow'; connectionId: string; agentId: string; name: string; authorizeUrl: string }
    | { kind: 'success'; name: string }

const SCREEN_DEPTH: Record<SlackProScreen['kind'], number> = { accounts: 0, token: 1, pick: 1, allow: 2, success: 3 }

export type SlackProDialogViewProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    overview: AppsOverview | null
    // Opened to add an account: the app's presentation first, even with accounts connected.
    intro?: boolean
    teamName: string | null
    tokenReady: boolean
    candidates: SlackCandidate[]
    screen: SlackProScreen
    pending: string | null
    error: string | null
    onConnectStart: () => void
    onRenewToken: () => void
    onSubmitToken: (pasted: string) => void
    onPick: (agentId: string) => void
    onReconnect: (connection: AppConnectionView) => void
    onDisconnect: (connection: AppConnectionView) => void
    onAddSlot: () => void
    onRemoveSlot: () => void
    onBack: () => void
    onDone: () => void
}

export function SlackProDialogView(props: SlackProDialogViewProps) {
    const t = useTranslations('dialogs.slackPro')
    const { open, onOpenChange, overview, screen, pending, error } = props
    const intro = screen.kind === 'accounts' && isPaidAppIntro(overview, props.intro)
    const header =
        screen.kind === 'token'
            ? { title: t('token.title'), description: t('token.description'), onBack: props.onBack, backLabel: 'Slack Pro' }
            : screen.kind === 'pick'
              ? { title: t('pick.title'), description: t('pick.description'), onBack: props.onBack, backLabel: 'Slack Pro' }
              : screen.kind === 'allow'
                ? { title: t('allow.header'), description: t('allow.description'), onBack: props.onBack, backLabel: 'Slack Pro' }
                : screen.kind === 'accounts' && !intro
                  ? { title: 'Slack Pro', description: props.teamName ? t('connectedTo', { team: props.teamName }) : t('description') }
                  : null

    return (
        <PaidAppDialogFrame slug="slack" name="Slack Pro" hiddenDescription={t('description')} open={open} onOpenChange={onOpenChange} header={header} stepKey={screen.kind} depth={SCREEN_DEPTH[screen.kind]}>
            {screen.kind === 'accounts' && (
                <PaidAppAccountsStep
                    presentation={SLACK_PRESENTATION}
                    overview={overview}
                    intro={intro}
                    pending={pending}
                    error={error}
                    notice={
                        !props.tokenReady && (
                            <Alert variant="warning" className="mx-4 mt-4 w-auto">
                                <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                                    <span>{t('tokenMissing')}</span>
                                    <Button size="sm" variant="outline" onClick={props.onRenewToken}>
                                        {t('tokenRenew')}
                                    </Button>
                                </AlertDescription>
                            </Alert>
                        )
                    }
                    onConnectStart={props.onConnectStart}
                    onReconnect={props.onReconnect}
                    onDisconnect={props.onDisconnect}
                    onAddSlot={props.onAddSlot}
                    onRemoveSlot={props.onRemoveSlot}
                />
            )}
            {screen.kind === 'token' && <SlackTokenScreen pending={pending === 'token'} error={error} teamName={props.teamName} onSubmit={props.onSubmitToken} />}
            {screen.kind === 'pick' && <SlackPickScreen candidates={props.candidates} pending={pending} error={error} onPick={props.onPick} />}
            {screen.kind === 'allow' && <SlackAllowScreen agentId={screen.agentId} name={screen.name} authorizeUrl={screen.authorizeUrl} />}
            {screen.kind === 'success' && <SuccessScreen slug="slack" label={screen.name} onDone={props.onDone} />}
        </PaidAppDialogFrame>
    )
}
