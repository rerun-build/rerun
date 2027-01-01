'use client'

import { CoworkerFace } from '@rerun/ui/inbox'
import { StatusDot } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { AdminLinkButton, MicrosoftSignInButton, type MicrosoftAccount } from '@/components/apps/TeamsViews'
import { Checkbox } from '@/components/ui/checkbox'
import { Icon } from '@/components/ui/icon'
import { PanelList, PanelSection } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { providerGlyph } from '@/lib/engine/provider-icons'
import { FOREMAN_AGENT_ID } from '@rerun/contracts'

import { ADDON_EVENTS, withEvent, type AddonBlockProps, type AddonCoworker, type AddonMember } from './addon'
import { CostBlock } from './AddonBlocks'
import { AccountMenu, useLockReason } from './AddonConnection'
import { RulesBlock } from './AddonRules'
import { useAddonText } from './useAddonText'

const MicrosoftGlyph = providerGlyph('microsoft')

const ACCOUNT_LINE = { new: 'once', waitingAdmin: 'waitingAdminHint', connected: null, expired: 'expired' } as const

type TeamsInlineProps = AddonBlockProps & {
    // Null for whoever may not connect an app: the sign-in is not theirs.
    microsoft: MicrosoftAccount | null
    joining: string[]
    onSignIn: () => void
    onAdminLinkCopied: () => void
    onDisconnect: () => void
    onJoin: (coworkerId: string) => void
    onLeave: (coworkerId: string) => void
}

function MicrosoftSection({ microsoft, joining, onSignIn, onAdminLinkCopied, onDisconnect }: { microsoft: MicrosoftAccount } & Pick<TeamsInlineProps, 'joining' | 'onSignIn' | 'onAdminLinkCopied' | 'onDisconnect'>) {
    const t = useTranslations('dialogs.teams')
    const { t: tAddons } = useAddonText()
    const line = ACCOUNT_LINE[microsoft.status]
    const connected = microsoft.status === 'connected'
    const waiting = microsoft.status === 'waitingAdmin'
    return (
        <PanelSection label={tAddons('connection.title')} aside={!connected && <AdminLinkButton microsoft={microsoft} onCopied={onAdminLinkCopied} />}>
            <PanelList>
                <PanelRow
                    className="min-h-16"
                    leading={<Icon icon={MicrosoftGlyph} size="md" />}
                    title={microsoft.organization ?? (waiting ? t('waitingAdmin') : t('account'))}
                    description={line && t(line)}
                    actions={
                        <>
                            {connected ? (
                                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    <StatusDot tone="success" />
                                    {tAddons('connection.connected')}
                                </span>
                            ) : (
                                !waiting && <MicrosoftSignInButton microsoft={microsoft} onSignIn={onSignIn} />
                            )}
                            {microsoft.organization && <AccountMenu name={microsoft.organization} disabled={joining.length > 0} onSelect={onDisconnect} />}
                        </>
                    }
                />
            </PanelList>
        </PanelSection>
    )
}

function WakeEvents({ addon, onChange, row }: AddonBlockProps & { row: AddonCoworker }) {
    const t = useTranslations('dialogs.teams')
    const { t: tAddons } = useAddonText()
    return (
        <fieldset disabled={row.locked} className="flex flex-wrap items-center gap-x-5 gap-y-2 pb-1">
            <legend className="float-start text-xs text-muted-foreground">{t('wakes')}</legend>
            {ADDON_EVENTS.teams.map(event => (
                <label key={event.key} className="flex min-h-6 cursor-pointer items-center gap-2 text-xs has-disabled:cursor-default">
                    <Checkbox size="sm" disabled={row.locked} checked={row.events.includes(event.key)} onCheckedChange={on => onChange(withEvent(addon, row, event.key, on === true))} />
                    {tAddons(`wake.events.${event.key}`)}
                </label>
            ))}
        </fieldset>
    )
}

function CoworkerRow({ member, addon, onChange, microsoft, joining, onJoin, onLeave }: TeamsInlineProps & { member: AddonMember }) {
    const t = useTranslations('dialogs.teams')
    const lockReason = useLockReason()
    const row = addon.coworkers.find(coworker => coworker.id === member.id)
    const account = addon.accounts.find(item => item.id === row?.accountId)
    const busy = joining.includes(member.id)
    const inTeams = !!row && !busy && account?.status !== 'connecting'
    const signInFirst = !row && microsoft?.status !== 'connected' ? t('signInFirst') : undefined
    return (
        <PanelToggle
            leading={<CoworkerFace agentId={member.id} size={32} />}
            title={member.name}
            description={inTeams ? t('inTeams') : row || busy ? t('adding') : undefined}
            checked={!!row || busy}
            disabled={busy}
            onCheckedChange={on => (on ? onJoin(member.id) : onLeave(member.id))}
            disabledReason={lockReason(member.locked || addon.locked?.connection) ?? signInFirst}
        >
            {row && inTeams && <WakeEvents addon={addon} onChange={onChange} row={row} />}
        </PanelToggle>
    )
}

// Teams without a window: Microsoft at the top of the page, then one switch per coworker, which opens
// what wakes it. The Chief of Staff keeps one conversation per person, which a thread is not.
export function TeamsInline(props: TeamsInlineProps) {
    const t = useTranslations('dialogs.teams')
    const { addon, onChange, microsoft, joining, onSignIn, onAdminLinkCopied, onDisconnect } = props
    const coworkers = addon.team.filter(member => member.id !== FOREMAN_AGENT_ID)
    return (
        <div className="flex flex-col gap-6 @container/addon">
            {microsoft && <MicrosoftSection microsoft={microsoft} joining={joining} onSignIn={onSignIn} onAdminLinkCopied={onAdminLinkCopied} onDisconnect={onDisconnect} />}
            {coworkers.length > 0 && (
                <PanelSection label={t('coworkers')}>
                    <PanelList>
                        {coworkers.map(member => (
                            <CoworkerRow key={member.id} member={member} {...props} />
                        ))}
                    </PanelList>
                </PanelSection>
            )}
            <RulesBlock addon={addon} onChange={onChange} />
            <CostBlock addon={addon} />
        </div>
    )
}
