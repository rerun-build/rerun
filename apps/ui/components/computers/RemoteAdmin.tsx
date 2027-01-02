'use client'

import { ADMIN_DURATIONS, expiryOf, type ApprovalDuration, type ComputerAdmin, type RemoteAdminChange } from '@rerun/contracts'
import { shortUntil } from '@rerun/i18n/format'
import { PanelRadioGroup, PanelRow, PanelToggle } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { setComputerAdminAction } from '@/app/api/_actions/remote-computers.actions'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useErrorText } from '@/hooks/useErrorText'
import type { ComputerItem } from '@/lib/computers/types'
import { CalendarClock, ChevronDownIcon, ShieldAlertIcon } from '@/lib/icons'

// The same setting on the computer it is about: what was just picked shows until the hub's answer is read back.
export function RemoteAdminSetting({ computer, admin, fullAccess, onChanged }: { computer: ComputerItem; admin: ComputerAdmin; fullAccess: boolean; onChanged: () => Promise<void> | void }) {
    const t = useTranslations('computers.detail.admin')
    const errorText = useErrorText()
    const [picked, setPicked] = useState<RemoteAdminChange | null>(null)

    const change = async (next: RemoteAdminChange) => {
        setPicked(next)
        try {
            const result = await setComputerAdminAction(computer.id, next)
            if (!result.ok) toast.error(errorText(result))
            else if (next.on && !result.admin.on && !result.admin.pending) toast.error(t('refused', { name: computer.name }))
            await onChanged()
        } catch {
            toast.error(errorText({ code: 'generic' }))
        } finally {
            setPicked(null)
        }
    }

    return <RemoteAdminToggle computerName={computer.name} online={computer.status !== 'offline'} fullAccess={fullAccess} admin={{ ...admin, ...picked }} onTurnOn={until => void change({ on: true, until })} onTurnOff={() => void change({ on: false, until: null })} />
}

type RemoteAdminProps = {
    computerName: string
    online: boolean
    fullAccess: boolean
    admin: ComputerAdmin
    onTurnOn: (until: string | null) => void
    onTurnOff: () => void
}

// Admin commands among the computer's approvals, for the person who linked it, wherever they are. Only
// they lend its administrator rights, and only once its password waits in its own keychain. Turning it off
// never waits for that.
function RemoteAdminToggle({ computerName, online, fullAccess, admin, onTurnOn, onTurnOff }: RemoteAdminProps) {
    const t = useTranslations('computers.detail.admin')
    const [asking, setAsking] = useState(false)
    const notReady = admin.ready ? undefined : t('needsPassword', { name: computerName })
    const blocked = !admin.mine ? t('ownerOnly', { owner: admin.ownerName || 'none' }) : admin.on ? undefined : notReady
    const turnOn = (duration: ApprovalDuration) => {
        setAsking(false)
        onTurnOn(expiryOf(duration))
    }
    return (
        <>
            <PanelToggle
                icon={ShieldAlertIcon}
                title={t('title')}
                description={blocked ?? (admin.on && !online ? t('waiting', { name: computerName }) : t('hint', { name: computerName }))}
                checked={admin.on}
                onCheckedChange={on => (on ? setAsking(true) : onTurnOff())}
                disabledReason={blocked}
                data-testid="computer-admin-remote"
            >
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-warning">{fullAccess && t('fullAccess')}</span>
                    <EndMenu until={admin.until} disabled={!!blocked || !admin.ready} onPick={turnOn} />
                </div>
            </PanelToggle>
            <AdminConsentDialog open={asking} onOpenChange={setAsking} computerName={computerName} fullAccess={fullAccess} onConfirm={turnOn} />
        </>
    )
}

// The owner's explicit yes: what it gives away, and for how long.
function AdminConsentDialog({ open, onOpenChange, computerName, fullAccess, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; computerName: string; fullAccess: boolean; onConfirm: (duration: ApprovalDuration) => void }) {
    const t = useTranslations('computers.detail.admin')
    const tDurations = useTranslations('computers.detail.coworkers.durations')
    const [duration, setDuration] = useState<ApprovalDuration>('tonight')
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeaderBar icon={ShieldAlertIcon} title={t('confirmTitle', { name: computerName })} description={t('confirmBody')} />
                <div className="space-y-3">
                    <PanelRadioGroup label={t('howLong')}>
                        {ADMIN_DURATIONS.map(value => (
                            <PanelRow key={value} title={tDurations(value)} description={value === 'none' ? t('untilTurnedOff') : undefined} checked={duration === value} onClick={() => setDuration(value)} />
                        ))}
                    </PanelRadioGroup>
                    <p className={fullAccess ? 'text-xs text-warning' : 'text-xs text-muted-foreground'}>{t(fullAccess ? 'fullAccess' : 'followsMode')}</p>
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('cancel')}
                    </Button>
                    <Button onClick={() => onConfirm(duration)}>{t('confirm')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

function EndMenu({ until, disabled, onPick }: { until: string | null; disabled: boolean; onPick: (duration: ApprovalDuration) => void }) {
    const t = useTranslations('computers.detail.admin')
    const tCoworkers = useTranslations('computers.detail.coworkers')
    const locale = useLocale()
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild disabled={disabled}>
                <Button variant="outline" size="sm" className="ms-auto" aria-label={t('howLong')}>
                    <CalendarClock className="size-3.5" />
                    {until === null ? tCoworkers('noEnd') : tCoworkers('ends', { when: shortUntil(until, locale) })}
                    <ChevronDownIcon className="text-muted-foreground" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
                {ADMIN_DURATIONS.map(duration => (
                    <DropdownMenuItem key={duration} onSelect={() => onPick(duration)}>
                        {tCoworkers(`durations.${duration}`)}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
