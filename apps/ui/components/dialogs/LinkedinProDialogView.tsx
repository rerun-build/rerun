'use client'

import type { AppConnectionView, AppsOverview } from '@/lib/apps/types'
import { CheckpointScreen, ConnectScreen, LINKEDIN_PRESENTATION, type ApprovalWait, type LinkedinCredentials } from '@/components/apps/LinkedinProViews'
import { SuccessScreen, connectHint } from '@/components/apps/PaidAppViews'
import { PaidAppAccountsStep, PaidAppDialogFrame, isPaidAppIntro } from '@/components/dialogs/PaidAppDialogFrame'
import { useTranslations } from 'next-intl'

export type LinkedinProScreen =
    | { kind: 'accounts' }
    | { kind: 'connect'; reconnect: { id: string; label: string | null } | null }
    | { kind: 'checkpoint'; connectionId: string; checkpointType: string; sentTo: string | null }
    | { kind: 'success'; label: string | null }

const SCREEN_DEPTH: Record<LinkedinProScreen['kind'], number> = { accounts: 0, connect: 1, checkpoint: 2, success: 3 }

export type LinkedinProDialogViewProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    overview: AppsOverview | null
    // Opened to add an account: the app's presentation first, even with accounts connected.
    intro?: boolean
    screen: LinkedinProScreen
    pending: string | null
    error: string | null
    defaultCountry: string
    approvalWait?: ApprovalWait | null
    // For the lab: the connect screen opened on the cookie.
    initialSignIn?: 'password' | 'cookie'
    onConnectStart: () => void
    onReconnect: (connection: AppConnectionView) => void
    onDisconnect: (connection: AppConnectionView) => void
    onAddSlot: () => void
    onRemoveSlot: () => void
    onBack: () => void
    onSubmitCredentials: (credentials: LinkedinCredentials) => void
    onSubmitCode: (code?: string) => void
    onResend: () => void
    onDone: () => void
}

export function LinkedinProDialogView(props: LinkedinProDialogViewProps) {
    const t = useTranslations('dialogs.linkedinPro')
    const { open, onOpenChange, overview, screen, pending, error } = props
    const intro = screen.kind === 'accounts' && isPaidAppIntro(overview, props.intro)
    // The intro and the success screen are shown whole, without the header; every other screen goes
    // back from it.
    const header =
        screen.kind === 'connect'
            ? { title: screen.reconnect ? t('connect.reconnectTitle') : t('connect.title'), description: connectHint(overview, screen.reconnect?.label), onBack: props.onBack, backLabel: 'LinkedIn Pro' }
            : screen.kind === 'checkpoint'
              ? { title: t('checkpoint.title'), description: t('checkpoint.hint'), onBack: props.onBack, backLabel: t('connect.title') }
              : screen.kind === 'accounts' && !intro
                ? { title: 'LinkedIn Pro', description: t('description') }
                : null

    return (
        <PaidAppDialogFrame slug="linkedin" name="LinkedIn Pro" hiddenDescription={t('connectDescription')} open={open} onOpenChange={onOpenChange} header={header} stepKey={screen.kind} depth={SCREEN_DEPTH[screen.kind]}>
            {screen.kind === 'accounts' && (
                <PaidAppAccountsStep
                    presentation={LINKEDIN_PRESENTATION}
                    overview={overview}
                    intro={intro}
                    pending={pending}
                    error={error}
                    onConnectStart={props.onConnectStart}
                    onReconnect={props.onReconnect}
                    onDisconnect={props.onDisconnect}
                    onAddSlot={props.onAddSlot}
                    onRemoveSlot={props.onRemoveSlot}
                />
            )}
            {screen.kind === 'connect' && <ConnectScreen defaultCountry={props.defaultCountry} initialMethod={props.initialSignIn} pending={pending === 'connect'} error={error} onSubmit={props.onSubmitCredentials} />}
            {screen.kind === 'checkpoint' && (
                <CheckpointScreen checkpointType={screen.checkpointType} sentTo={screen.sentTo} pending={pending === 'checkpoint'} error={error} waiting={props.approvalWait} onSubmit={props.onSubmitCode} onResend={props.onResend} />
            )}
            {screen.kind === 'success' && <SuccessScreen slug="linkedin" label={screen.label} onDone={props.onDone} />}
        </PaidAppDialogFrame>
    )
}
