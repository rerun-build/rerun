'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import type { CountryCode } from 'libphonenumber-js/min'
import { useTranslations } from 'next-intl'
import type { RoutingCoworker, SenderRoute, SenderRoutingView, UnlistedRoute } from '@/app/api/_services/sender-routes.service'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelList, PanelScroller, PanelSection } from '@/components/ui/panel-list'
import { PANEL_CARD, PanelRow, PANEL_ROW_SEPARATOR } from '@/components/ui/panel-row'
import { PhoneNumberInput } from '@/components/ui/phone-number-input'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { AlertCircleIcon, ArrowRightIcon, ChevronRightIcon, EyeIcon, LockIcon, PlusIcon, XIcon } from '@/lib/icons'
import { countryOfTyped, formatE164, toE164 } from '@/lib/phone/normalize'
import { cn } from '@/lib/utils'
import { AccountAvatar } from './PaidAppViews'

const MIN_DIGITS = 7
const EVERYONE = 'everyone'
const NOBODY = 'nobody'

export type NewSender = { number: string; name: string | null; agentId: string }

// What a coworker reads on the number, shown on its row: the chats it sees, and whether it may reply.
export type CoworkerReach = { seen: number; total: number; readOnly: boolean }
// `reachOf` is null while the chats of the number load.
type CoworkerAccessEntry = { reachOf: (agentId: string) => CoworkerReach | null; onOpen: (agentId: string) => void }

type WhatsappRoutingScreenProps = {
    routing: SenderRoutingView | null
    defaultCountry: CountryCode
    // The row being saved: a route's id, 'add' or 'unlisted'.
    pending: string | null
    error: string | null
    onAdd: (sender: NewSender) => Promise<boolean>
    onRouteAgent: (route: SenderRoute, agentId: string) => void
    onRemove: (route: SenderRoute) => void
    onUnlisted: (unlisted: UnlistedRoute) => void
    coworkerAccess?: CoworkerAccessEntry
}

// Who answers on a WhatsApp number the whole team shares: each sender listed wakes their coworker,
// anyone else the default one. Every choice is saved as it is made.
export function WhatsappRoutingScreen({ routing, defaultCountry, pending, error, onAdd, onRouteAgent, onRemove, onUnlisted, coworkerAccess }: WhatsappRoutingScreenProps) {
    const t = useTranslations('dialogs.whatsappPro.routing')
    if (!routing)
        return error ? (
            <div className="p-4">
                <RoutingError error={error} />
            </div>
        ) : (
            <RoutingSkeleton />
        )
    const { coworkers, unlisted } = routing
    const holders = coworkers.filter(coworker => routing.access[coworker.id])

    return (
        <PanelScroller className="space-y-4 p-4">
            {error && <RoutingError error={error} />}
            {coworkerAccess && holders.length > 0 && (
                <PanelSection label={t('coworkers')} description={t('coworkersHint')}>
                    <CoworkerRows coworkers={holders} entry={coworkerAccess} />
                </PanelSection>
            )}
            <PanelSection label={t('senders')} description={t('sendersHint')}>
                <div className="space-y-2">
                    {routing.senders.length > 0 && (
                        <div className={cn('overflow-hidden', PANEL_CARD)}>
                            {routing.senders.map(route => {
                                const name = route.name ?? formatE164(route.number)
                                return (
                                    <RoutingCard key={route.id} bare leading={<SenderLine name={name} number={route.name ? formatE164(route.number) : null} />}>
                                        <CoworkerSelect label={t('coworkerOf', { name })} coworkers={coworkers} value={route.agentId} disabled={pending === route.id} onChange={agentId => onRouteAgent(route, agentId)} />
                                        <Button variant="ghost" size="icon-sm" className="shrink-0 text-muted-foreground" aria-label={t('remove', { name })} disabled={pending === route.id} onClick={() => onRemove(route)}>
                                            <XIcon />
                                        </Button>
                                    </RoutingCard>
                                )
                            })}
                        </div>
                    )}
                    {coworkers.length > 0 && <AddSender coworkers={coworkers} defaultCountry={defaultCountry} pending={pending === 'add'} onAdd={onAdd} />}
                </div>
            </PanelSection>
            <PanelSection label={t('anyoneElse')} description={t('anyoneElseHint')}>
                <RoutingCard
                    leading={
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="text-sm font-medium">{t('unlistedTitle')}</span>
                            <span className="text-xs text-muted-foreground">{t('unlistedHint')}</span>
                        </span>
                    }
                    fullWidthOnMobile
                >
                    <CoworkerSelect
                        label={t('unlistedTitle')}
                        coworkers={coworkers}
                        value={unlisted.kind === 'agent' ? unlisted.agentId : unlisted.kind}
                        disabled={pending === 'unlisted'}
                        onChange={value => onUnlisted(value === EVERYONE || value === NOBODY ? { kind: value } : { kind: 'agent', agentId: value })}
                        extra={
                            <>
                                <SelectSeparator />
                                <SelectItem value={EVERYONE}>{t('everyone')}</SelectItem>
                                <SelectItem value={NOBODY}>{t('nobody')}</SelectItem>
                            </>
                        }
                    />
                    <span className="size-8 shrink-0 max-sm:hidden" />
                </RoutingCard>
            </PanelSection>
        </PanelScroller>
    )
}

function CoworkerRows({ coworkers, entry }: { coworkers: RoutingCoworker[]; entry: CoworkerAccessEntry }) {
    const t = useTranslations('dialogs.whatsappPro.routing')
    return (
        <PanelList>
            {coworkers.map(coworker => {
                const reach = entry.reachOf(coworker.id)
                return (
                    <PanelRow
                        key={coworker.id}
                        onClick={() => entry.onOpen(coworker.id)}
                        leading={<AgentBuddy agentId={coworker.id} size={32} animated={false} facing="right" />}
                        title={coworker.name}
                        actions={
                            <>
                                {reach ? (
                                    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums" aria-label={t('reach', { seen: reach.seen, total: reach.total })}>
                                        <EyeIcon className="size-3.5" />
                                        {reach.seen}/{reach.total}
                                    </span>
                                ) : (
                                    <Skeleton className="h-3.5 w-9 shrink-0" />
                                )}
                                {reach?.readOnly && <LockIcon className="size-3.5 shrink-0 text-muted-foreground" aria-label={t('readOnly')} />}
                                <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
                            </>
                        }
                    />
                )
            })}
        </PanelList>
    )
}

export function RoutingError({ error }: { error: string }) {
    return (
        <Alert variant="danger">
            <AlertCircleIcon />
            <AlertDescription>{error}</AlertDescription>
        </Alert>
    )
}

// What is routed on the left, the arrow, then who it goes to. On a phone the choice goes under it.
// `bare` when it is one line of a block of them, which carries the surface.
function RoutingCard({ leading, fullWidthOnMobile = false, bare = false, children }: { leading: ReactNode; fullWidthOnMobile?: boolean; bare?: boolean; children: ReactNode }) {
    return (
        <div className={cn(bare ? 'group/row ps-4' : cn(PANEL_CARD, 'px-4'))}>
            <div className={cn('flex flex-col gap-2 py-3 sm:flex-row sm:items-center', bare && cn('pe-4', PANEL_ROW_SEPARATOR))}>
                <div className="flex min-w-0 flex-1">{leading}</div>
                <div className={cn('flex items-center gap-2', !fullWidthOnMobile && 'max-sm:ps-10.5')}>
                    <ArrowRightIcon className="size-4 shrink-0 text-muted-foreground max-sm:hidden rtl:rotate-180" />
                    {children}
                </div>
            </div>
        </div>
    )
}

function SenderLine({ name, number }: { name: string; number: string | null }) {
    return (
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <AccountAvatar name={name} />
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{name}</span>
                {number && (
                    <span className="truncate text-xs text-muted-foreground tabular-nums" dir="ltr">
                        {number}
                    </span>
                )}
            </span>
        </div>
    )
}

type CoworkerSelectProps = { label: string; coworkers: RoutingCoworker[]; value: string; placeholder?: string; disabled?: boolean; onChange: (value: string) => void; extra?: ReactNode; className?: string }

function CoworkerSelect({ label, coworkers, value, placeholder, disabled, onChange, extra, className }: CoworkerSelectProps) {
    return (
        <Select value={value} onValueChange={onChange} disabled={disabled}>
            <SelectTrigger size="sm" className={cn('w-full min-w-0 sm:w-48', className)} aria-label={label}>
                <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
                {coworkers.map(coworker => (
                    <SelectItem key={coworker.id} value={coworker.id}>
                        <span className="flex min-w-0 items-center gap-2">
                            <AgentBuddy agentId={coworker.id} size={18} animated={false} facing="right" />
                            <span className="truncate">{coworker.name}</span>
                        </span>
                    </SelectItem>
                ))}
                {extra}
            </SelectContent>
        </Select>
    )
}

// A number to add, with the name the team knows its sender by and the coworker who answers them. The
// coworker is never guessed: picking one gives it the number, so only the admin's choice may.
function AddSender({ coworkers, defaultCountry, pending, onAdd }: { coworkers: RoutingCoworker[]; defaultCountry: CountryCode; pending: boolean; onAdd: (sender: NewSender) => Promise<boolean> }) {
    const t = useTranslations('dialogs.whatsappPro.routing')
    const [open, setOpen] = useState(false)
    const [number, setNumber] = useState('')
    const [name, setName] = useState('')
    const [agentId, setAgentId] = useState('')
    const [country, setCountry] = useState<CountryCode>(defaultCountry)
    const [invalid, setInvalid] = useState(false)
    const [coworkerMissing, setCoworkerMissing] = useState(false)

    if (!open) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="flex w-full items-center gap-2.5 rounded-xl border border-dashed px-3 py-2 text-start text-sm text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground"
            >
                <PlusIcon className="size-4" />
                {t('addSender')}
            </button>
        )
    }

    const reset = () => {
        setNumber('')
        setName('')
        setAgentId('')
        setInvalid(false)
        setCoworkerMissing(false)
        setOpen(false)
    }

    const submit = async (event: FormEvent) => {
        event.preventDefault()
        if (pending) return
        const e164 = toE164(number, countryOfTyped(number, country))
        setInvalid(!e164)
        setCoworkerMissing(!agentId)
        if (e164 && agentId && (await onAdd({ number: e164, name: name.trim() || null, agentId }))) reset()
    }

    return (
        <form onSubmit={submit} className={cn('space-y-2 p-3', PANEL_CARD)}>
            <PhoneNumberInput
                label={t('number')}
                autoFocus
                value={number}
                onChange={value => {
                    setInvalid(false)
                    setNumber(value)
                }}
                country={country}
                onCountryChange={setCountry}
            />
            {invalid && <p className="text-[11px] text-destructive">{t('invalidNumber')}</p>}
            <Field label={t('name')}>
                <Input value={name} maxLength={80} onChange={event => setName(event.target.value)} placeholder={t('namePlaceholder')} />
            </Field>
            <Field label={t('answeredBy')}>
                <CoworkerSelect
                    label={t('answeredBy')}
                    coworkers={coworkers}
                    value={agentId}
                    placeholder={t('pickCoworker')}
                    className="sm:w-full"
                    onChange={value => {
                        setCoworkerMissing(false)
                        setAgentId(value)
                    }}
                />
            </Field>
            {coworkerMissing && <p className="text-[11px] text-destructive">{t('coworkerMissing')}</p>}
            <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={reset}>
                    {t('cancel')}
                </Button>
                <Button type="submit" size="sm" loading={pending} disabled={number.replace(/\D/g, '').length < MIN_DIGITS}>
                    {t('add')}
                </Button>
            </div>
        </form>
    )
}

function RoutingSkeleton() {
    return (
        <div className="space-y-4 p-4">
            <div className="space-y-2.5">
                <Skeleton className="h-3.5 w-16" />
                <div className={cn('overflow-hidden', PANEL_CARD)}>
                    {[0, 1].map(index => (
                        <div key={index} className="group/row flex items-center gap-3 ps-4">
                            <Skeleton className="size-8 rounded-full" />
                            <div className={cn('flex flex-1 items-center gap-3 py-3 pe-4', PANEL_ROW_SEPARATOR)}>
                                <div className="flex-1 space-y-1.5">
                                    <Skeleton className="h-3.5 w-24" />
                                    <Skeleton className="h-2.5 w-32" />
                                </div>
                                <Skeleton className="h-8 w-48 max-sm:hidden" />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    )
}
