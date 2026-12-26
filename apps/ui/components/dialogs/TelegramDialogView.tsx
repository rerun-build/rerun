'use client'

import { useTranslations } from 'next-intl'
import { TelegramIntroScreen, TelegramPickScreen, TelegramReadyScreen, TelegramTokenScreen, useTelegramAccountLook, type TelegramCoworker } from '@/components/apps/TelegramViews'
import { AccountsScreen, AccountsSkeleton } from '@/components/apps/PaidAppViews'
import { PaidAppDialogFrame, isPaidAppIntro } from '@/components/dialogs/PaidAppDialogFrame'
import type { AppConnectionView, AppsOverview } from '@/lib/apps/types'

export type TelegramScreen =
    | { kind: 'accounts' }
    | { kind: 'pick' }
    // `reconnect`: a new token for a bot BotFather revoked, back to the list rather than the pick.
    | { kind: 'token'; coworker: TelegramCoworker; reconnect?: boolean }
    | { kind: 'ready'; coworker: TelegramCoworker; username: string }

const DEPTH: Record<TelegramScreen['kind'], number> = { accounts: 0, pick: 1, token: 2, ready: 3 }

export type TelegramDialogViewProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    overview: AppsOverview | null
    // Opened to add a coworker: the presentation first, even with bots connected.
    intro?: boolean
    candidates: TelegramCoworker[]
    screen: TelegramScreen
    pending: string | null
    error: string | null
    onConnectStart: () => void
    onPick: (coworker: TelegramCoworker) => void
    onSubmitToken: (token: string) => void
    onReconnect: (connection: AppConnectionView) => void
    onDisconnect: (connection: AppConnectionView) => void
    onAddSlot: () => void
    onRemoveSlot: () => void
    onBack: () => void
    onDone: () => void
}

export function TelegramDialogView(props: TelegramDialogViewProps) {
    const t = useTranslations('dialogs.telegram')
    const { open, onOpenChange, overview, screen, pending, error } = props
    const look = useTelegramAccountLook()
    const intro = screen.kind === 'accounts' && isPaidAppIntro(overview, props.intro)
    const back = { onBack: props.onBack, backLabel: 'Telegram Pro' }
    const header =
        screen.kind === 'pick'
            ? { title: t('pick.title'), description: t('pick.description'), ...back }
            : screen.kind === 'token'
              ? { title: t('token.title', { name: screen.coworker.name }), description: t('token.description'), ...back }
              : screen.kind === 'accounts' && !intro
                ? { title: 'Telegram Pro', description: t('description') }
                : null

    return (
        <PaidAppDialogFrame slug="telegram" name="Telegram Pro" hiddenDescription={t('description')} open={open} onOpenChange={onOpenChange} header={header} stepKey={screen.kind} depth={DEPTH[screen.kind]}>
            {screen.kind === 'accounts' &&
                (!overview ? (
                    <AccountsSkeleton />
                ) : intro ? (
                    <TelegramIntroScreen overview={overview} pending={pending} onConnectStart={props.onConnectStart} onAddSlot={props.onAddSlot} onRemoveSlot={props.onRemoveSlot} />
                ) : (
                    <>
                        {error && <p className="px-4 pt-3 text-[11px] text-destructive">{error}</p>}
                        <AccountsScreen
                            overview={overview}
                            pending={pending}
                            accountLook={look}
                            onConnectStart={props.onConnectStart}
                            onReconnect={props.onReconnect}
                            onDisconnect={props.onDisconnect}
                            onAddSlot={props.onAddSlot}
                            onRemoveSlot={props.onRemoveSlot}
                        />
                    </>
                ))}
            {screen.kind === 'pick' && <TelegramPickScreen coworkers={props.candidates} onPick={props.onPick} />}
            {screen.kind === 'token' && <TelegramTokenScreen coworkerName={screen.coworker.name} pending={pending === 'token'} error={error} onSubmit={props.onSubmitToken} />}
            {screen.kind === 'ready' && <TelegramReadyScreen agentId={screen.coworker.id} name={screen.coworker.name} username={screen.username} onDone={props.onDone} />}
        </PaidAppDialogFrame>
    )
}
