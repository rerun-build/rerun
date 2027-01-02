'use client'

import { PaidAppHero } from '@/components/apps/PaidAppHero'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { isAppSlug } from '@/lib/apps/types'
import { cn } from '@/lib/utils'
import { isLentAddon } from '@rerun/contracts'
import { useAddonActions } from './addon-actions'
import { ADDON_EVENTS, COWORKER_IS_ACCOUNT, rowKey, type AddonBlockProps, type AddonChange, type AddonMember, type AddonView } from './addon'
import { CostBlock, CoworkersBlock } from './AddonBlocks'
import { ConnectionBlock, ConnectionOfOne, useLockReason } from './AddonConnection'
import { AddonIcon } from './AddonIcon'
import { CoworkerAddonRules, RulesBlock } from './AddonRules'
import { CoworkerAccounts } from './CoworkerAccounts'
import { MailLevelList } from './MailLevels'
import { useAddonText } from './useAddonText'
import { WakeMatrix, WakeOfOne } from './WakeBlocks'

const FRAME = 'flex flex-col gap-6 @container/addon'

function NotConnected({ addon }: { addon: AddonView }) {
    const { t, name, summary, cost } = useAddonText()
    const { connect } = useAddonActions()
    const locked = addon.locked?.connection
    const reason = useLockReason()(locked)
    const button = (
        <TooltipDisabledReason reason={reason}>
            <Button disabled={locked} onClick={() => connect(addon)}>
                {t('connect')}
            </Button>
        </TooltipDisabledReason>
    )
    if (isAppSlug(addon.slug))
        return (
            <PaidAppHero slug={addon.slug} name={name(addon)} icon={<AddonIcon slug={addon.slug} size="lg" />} pitch={summary(addon)}>
                {button}
                {addon.cost && <span className="text-xs text-white/70">{cost(addon.cost)}</span>}
            </PaidAppHero>
        )
    return (
        <>
            <div className="flex flex-col items-center gap-3 py-10 text-center">
                <AddonIcon slug={addon.slug} size="lg" />
                <p className="text-sm text-muted-foreground">{summary(addon)}</p>
                {button}
            </div>
            <CostBlock addon={addon} />
        </>
    )
}

// What only the workspace's machine knows: still asked, or not answered.
function MachineBlock({ machine }: { machine: NonNullable<AddonView['machine']> }) {
    const { t } = useAddonText()
    if (machine === 'loading') return <Skeleton className="h-36 rounded-xl" />
    return <p className="rounded-xl bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">{t('machineOff')}</p>
}

// An email wakes a coworker or not by its level: the one list says both.
function CoworkersOf(block: AddonBlockProps) {
    if (block.addon.slug === 'email') return <MailLevelList {...block} />
    return ADDON_EVENTS[block.addon.slug].length > 0 ? <WakeMatrix {...block} /> : <CoworkersBlock {...block} />
}

// Every add-on opens on the same blocks, in the same order: connection, coworkers and what wakes them,
// rules, cost. A block with nothing in it is left out.
export function AddonDetail({ addon, onChange, className }: AddonBlockProps & { className?: string }) {
    const block = { addon, onChange }
    const frame = cn(FRAME, className)
    if (addon.machine)
        return (
            <div className={frame}>
                <MachineBlock machine={addon.machine} />
                <CostBlock addon={addon} />
            </div>
        )
    if (!addon.connected)
        return (
            <div className={frame}>
                <NotConnected addon={addon} />
            </div>
        )
    return (
        <div className={frame}>
            <ConnectionBlock addon={addon} />
            <CoworkersOf {...block} />
            <RulesBlock {...block} />
            <CostBlock addon={addon} />
        </div>
    )
}

// The same settings from one coworker: only its own accounts, events and rules.
export function CoworkerAddonDetail({ addon, coworker, onChange }: AddonBlockProps & { coworker: AddonMember }) {
    if (addon.machine)
        return (
            <div className={FRAME}>
                <MachineBlock machine={addon.machine} />
            </div>
        )
    const ownRow = (row: { id: string }) => row.id === coworker.id
    const held = addon.coworkers.filter(ownRow)
    const isAccount = COWORKER_IS_ACCOUNT.includes(addon.slug)
    if (!addon.connected || (isAccount && held.length === 0))
        return (
            <div className={FRAME}>
                <NotConnected addon={{ ...addon, connected: false }} />
            </div>
        )
    // The workspace's own switches and the shared numbers stay on the page of the add-on.
    const own: AddonView = { ...addon, everyCoworker: false, coworkers: held, rules: { receivesMail: addon.rules.receivesMail } }
    const change: AddonChange = next => onChange({ ...addon, coworkers: addon.coworkers.map(row => next.coworkers.find(item => rowKey(item) === rowKey(row)) ?? row) })
    const connection = { addon, coworker: addon.team.find(ownRow) ?? held[0] ?? coworker, onChange }
    const accountsWake = isLentAddon(addon.slug) && ADDON_EVENTS[addon.slug].length > 0
    return (
        <div className={FRAME}>
            {accountsWake ? (
                <CoworkerAccounts {...connection} />
            ) : (
                <>
                    <ConnectionOfOne {...connection} />
                    <WakeOfOne addon={own} onChange={change} />
                </>
            )}
            <CoworkerAddonRules addon={own} onChange={change} />
            <CostBlock addon={addon} />
        </div>
    )
}
