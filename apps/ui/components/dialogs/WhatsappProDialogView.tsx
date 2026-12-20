'use client'

import type { CountryCode } from 'libphonenumber-js/min'
import type { AppConnectionView, AppsOverview } from '@/lib/apps/types'
import type { SenderRoute, SenderRoutingView, UnlistedRoute } from '@/app/api/_services/sender-routes.service'
import { SuccessScreen, connectHint } from '@/components/apps/PaidAppViews'
import { WhatsappAccessMirror } from '@/components/apps/WhatsappChatAccess'
import { RoutingError, WhatsappRoutingScreen, type CoworkerReach, type NewSender } from '@/components/apps/WhatsappRoutingScreen'
import { WHATSAPP_PRESENTATION, WhatsappConnectScreen, WhatsappLinkScreen, type WhatsappConnectInput, type WhatsappLinkMethod } from '@/components/apps/WhatsappProViews'
import { PaidAppAccountsStep, PaidAppDialogFrame, isPaidAppIntro } from '@/components/dialogs/PaidAppDialogFrame'
import { PanelScroller } from '@/components/ui/panel-list'
import { useTranslations } from 'next-intl'
import type { LinkupLinkCode } from '@/lib/apps/linkup/client'
import { OPEN_ACCESS, readsChat, type WhatsappChatAccess } from '@/lib/apps/whatsapp/chat-access'
import type { WhatsappChat } from '@/lib/apps/whatsapp/inbox'

export type WhatsappProScreen =
    | { kind: 'accounts' }
    | { kind: 'connect'; reconnect: { id: string; label: string | null } | null }
    | { kind: 'link'; connectionId: string; method: WhatsappLinkMethod; phoneNumber: string; link: LinkupLinkCode | null; expired: boolean }
    | { kind: 'success'; label: string | null }
    | { kind: 'routing'; connectionId: string; label: string | null }
    | { kind: 'access'; connectionId: string; label: string | null; agentId: string }

const SCREEN_DEPTH: Record<WhatsappProScreen['kind'], number> = { accounts: 0, connect: 1, routing: 1, access: 2, link: 2, success: 3 }

export type WhatsappProDialogViewProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    overview: AppsOverview | null
    // Opened to add an account: the app's presentation first, even with accounts connected.
    intro?: boolean
    screen: WhatsappProScreen
    pending: string | null
    error: string | null
    defaultCountry: CountryCode
    defaultMethod: WhatsappLinkMethod
    onConnectStart: () => void
    onReconnect: (connection: AppConnectionView) => void
    onDisconnect: (connection: AppConnectionView) => void
    onAddSlot: () => void
    onRemoveSlot: () => void
    onBack: () => void
    onSubmitNumber: (input: WhatsappConnectInput) => void
    onNewCode: () => void
    onSwitchMethod: () => void
    onDone: () => void
    // Who answers on each number. Without it, the accounts open nothing more.
    senderRouting?: SenderRoutingProps
    // What each coworker reads on the number and whether it may reply.
    chatAccess?: ChatAccessProps
}

// What each coworker reads is in the routing view; the chats of the number load beside it (null
// until they are there).
type ChatAccessProps = {
    chats: WhatsappChat[] | null
    onOpen: (agentId: string) => void
    onChange: (agentId: string, access: WhatsappChatAccess) => void
}

function accessOf(view: SenderRoutingView | null | undefined, agentId: string): WhatsappChatAccess {
    return view?.access[agentId] ?? OPEN_ACCESS
}

function reachOf(access: WhatsappChatAccess, chats: WhatsappChat[] | null): CoworkerReach | null {
    if (!chats) return null
    return { seen: chats.filter(chat => readsChat(access, chat.id)).length, total: chats.length, readOnly: access.readOnly }
}

export type SenderRoutingProps = {
    view: SenderRoutingView | null
    onOpen: (connection: AppConnectionView) => void
    onAdd: (sender: NewSender) => Promise<boolean>
    onRouteAgent: (route: SenderRoute, agentId: string) => void
    onRemove: (route: SenderRoute) => void
    onUnlisted: (unlisted: UnlistedRoute) => void
}

// The number a reconnect links again, read back from its label: "Jane (+33612345678)" or the bare number.
function numberInLabel(label: string | null | undefined): string {
    return label?.match(/\+\d{7,15}/)?.[0] ?? ''
}

// The name a number goes by, without the number its label ends with: "Jane (+33612345678)" reads "Jane".
function nameInLabel(label: string | null): string {
    return label?.replace(/\s*\(\+\d{7,15}\)$/, '') || label || 'WhatsApp'
}

function coworkerName(view: SenderRoutingView | null | undefined, agentId: string): string {
    return view?.coworkers.find(coworker => coworker.id === agentId)?.name ?? ''
}

type AccessScreenProps = { chats: WhatsappChat[] | null; access: WhatsappChatAccess; error: string | null; onChange: (access: WhatsappChatAccess) => void; coworker: { id: string; name: string } }

function AccessScreen({ chats, access, error, onChange, coworker }: AccessScreenProps) {
    return (
        <PanelScroller className="space-y-4 p-4">
            {error && <RoutingError error={error} />}
            <WhatsappAccessMirror coworker={coworker} chats={chats} access={access} onChange={onChange} />
        </PanelScroller>
    )
}

export function WhatsappProDialogView(props: WhatsappProDialogViewProps) {
    const t = useTranslations('dialogs.whatsappPro')
    const { open, onOpenChange, overview, screen, pending, error, chatAccess } = props
    const routingView = props.senderRouting?.view
    const intro = screen.kind === 'accounts' && isPaidAppIntro(overview, props.intro)
    // The intro and the success screen are shown whole, without the header; every other screen goes
    // back from it.
    const header =
        screen.kind === 'connect'
            ? { title: screen.reconnect ? t('connect.reconnectTitle') : t('connect.title'), description: connectHint(overview, screen.reconnect?.label), onBack: props.onBack, backLabel: 'WhatsApp Pro' }
            : screen.kind === 'link'
              ? { title: t('link.title'), description: t('link.hint'), onBack: props.onBack, backLabel: t('connect.title') }
              : screen.kind === 'routing'
                ? { title: t('routing.title'), description: t('routing.description', { account: nameInLabel(screen.label) }), onBack: props.onBack, backLabel: 'WhatsApp Pro' }
                : screen.kind === 'access'
                  ? { title: coworkerName(routingView, screen.agentId), description: nameInLabel(screen.label), onBack: props.onBack, backLabel: t('routing.title') }
                  : screen.kind === 'accounts' && !intro
                ? { title: 'WhatsApp Pro', description: t('description') }
                : null

    return (
        <PaidAppDialogFrame slug="whatsapp" name="WhatsApp Pro" hiddenDescription={t('connectDescription')} open={open} onOpenChange={onOpenChange} header={header} stepKey={screen.kind} depth={SCREEN_DEPTH[screen.kind]}>
            {screen.kind === 'accounts' && (
                <PaidAppAccountsStep
                    presentation={WHATSAPP_PRESENTATION}
                    overview={overview}
                    intro={intro}
                    pending={pending}
                    error={error}
                    onConnectStart={props.onConnectStart}
                    onReconnect={props.onReconnect}
                    onDisconnect={props.onDisconnect}
                    onAddSlot={props.onAddSlot}
                    onRemoveSlot={props.onRemoveSlot}
                    onRouting={props.senderRouting?.onOpen}
                />
            )}
            {screen.kind === 'connect' && (
                <WhatsappConnectScreen
                    defaultCountry={props.defaultCountry}
                    defaultMethod={props.defaultMethod}
                    initialPhone={numberInLabel(screen.reconnect?.label)}
                    pending={pending === 'connect'}
                    error={error}
                    onSubmit={props.onSubmitNumber}
                />
            )}
            {screen.kind === 'link' && (
                <WhatsappLinkScreen
                    method={screen.method}
                    phoneNumber={screen.phoneNumber}
                    link={screen.link}
                    expired={screen.expired}
                    pending={pending === 'connect'}
                    error={error}
                    onNewCode={props.onNewCode}
                    onSwitchMethod={props.onSwitchMethod}
                />
            )}
            {screen.kind === 'routing' && props.senderRouting && (
                <WhatsappRoutingScreen
                    routing={props.senderRouting.view?.connectionId === screen.connectionId ? props.senderRouting.view : null}
                    defaultCountry={props.defaultCountry}
                    pending={pending}
                    error={error}
                    onAdd={props.senderRouting.onAdd}
                    onRouteAgent={props.senderRouting.onRouteAgent}
                    onRemove={props.senderRouting.onRemove}
                    onUnlisted={props.senderRouting.onUnlisted}
                    coworkerAccess={chatAccess && { reachOf: agentId => reachOf(accessOf(routingView, agentId), chatAccess.chats), onOpen: chatAccess.onOpen }}
                />
            )}
            {screen.kind === 'access' && chatAccess && (
                <AccessScreen
                    chats={chatAccess.chats}
                    access={accessOf(routingView, screen.agentId)}
                    error={error}
                    onChange={access => chatAccess.onChange(screen.agentId, access)}
                    coworker={{ id: screen.agentId, name: coworkerName(routingView, screen.agentId) }}
                />
            )}
            {screen.kind === 'success' && <SuccessScreen slug="whatsapp" label={screen.label} onDone={props.onDone} />}
        </PaidAppDialogFrame>
    )
}
