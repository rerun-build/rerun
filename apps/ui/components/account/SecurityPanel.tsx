'use client'

import type { SecurityPasskey, SecuritySession, SecurityState } from '@/app/api/_actions/two-step.actions'
import { PasskeyDeviceLogo } from '@/components/account/PasskeyDeviceLogo'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { PanelRow } from '@/components/ui/panel-row'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { BACKUP_CODE_COUNT } from '@/lib/auth/two-step/record'
import type { SessionDevice } from '@/lib/auth/two-step/devices'
import { AlertTriangleIcon, KeyIcon, LockIcon, LockKeyholeIcon, LogOutIcon, MonitorIcon, PencilIcon, PlusIcon, ShieldCheckIcon, Smartphone, Trash2Icon } from '@/lib/icons'
import { shortDate, timeAgo } from '@rerun/i18n/format'
import { Badge, PanelList, PanelSection } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

export type SecurityPanelProps = {
    // Null while the account's methods and sessions are being read.
    security: SecurityState | null
    // Why a passkey cannot be added here (the desktop app on a Mac reaches no Touch ID).
    addPasskeyUnavailable?: string
    busy?: string | null
    // Offered where the organization lets its clients sign in with a password; absent elsewhere.
    password?: { changedAt: string | null; onSet: () => void }
    onSetUpApp: () => void
    onAddPasskey: () => void
    onRenamePasskey: (passkey: SecurityPasskey) => void
    onRemoveMethod: (methodId: string) => void
    onNewCodes: () => void
    onSignOutSession: (sessionId: string) => void
    onSignOutOthers: () => void
}

function useDeviceLabel() {
    const t = useTranslations('account.security.sessions.device')
    return (device: SessionDevice): string => {
        if (device.app === 'ios') return t('ios')
        if (device.app === 'android') return t('android')
        if (device.app === 'desktop') return device.os ? t('desktopOn', { os: device.os }) : t('desktop')
        if (device.app === 'browser') {
            if (device.browser && device.os) return t('browserOn', { browser: device.browser, os: device.os })
            if (device.browser) return t('browser', { browser: device.browser })
            if (device.os) return t('browserOnOs', { os: device.os })
        }
        return t('unknown')
    }
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000
const FEW_BACKUP_CODES = 3

function isPhone(device: SessionDevice): boolean {
    return device.app === 'ios' || device.app === 'android' || (device.app === 'browser' && device.phone)
}

function RemoveMethod({ title, lastMethod, busy, onConfirm, children }: { title: string; lastMethod: boolean; busy: boolean; onConfirm: () => void; children: ReactNode }) {
    const t = useTranslations('account.security')
    return (
        <ConfirmDialog title={title} description={lastMethod ? t('lastMethod') : undefined} confirmLabel={t('remove')} pending={busy} onConfirm={onConfirm}>
            {children}
        </ConfirmDialog>
    )
}

function PasskeyItem({ passkey, lastMethod, busy, onRename, onRemove }: { passkey: SecurityPasskey; lastMethod: boolean; busy: boolean; onRename: () => void; onRemove: () => void }) {
    const t = useTranslations('account.security')
    const locale = useLocale()
    const added = shortDate(passkey.createdAt, locale)
    const removeLabel = t('passkeys.removeTitle', { name: passkey.name })
    return (
        <PanelRow
            className="sm:ps-17"
            leading={<PasskeyDeviceLogo name={passkey.name} />}
            title={passkey.name}
            description={passkey.lastUsedAt ? t('passkeys.used', { added, used: timeAgo(passkey.lastUsedAt, locale) }) : t('passkeys.neverUsed', { added })}
            actions={
                <>
                    <TooltipLabeled label={t('passkeys.rename')}>
                        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('passkeys.rename')} onClick={onRename}>
                            <PencilIcon />
                        </Button>
                    </TooltipLabeled>
                    <TooltipLabeled label={t('remove')}>
                        <span className="inline-flex">
                            <RemoveMethod title={removeLabel} lastMethod={lastMethod} busy={busy} onConfirm={onRemove}>
                                <Button type="button" variant="ghost" size="icon-sm" aria-label={removeLabel} loading={busy}>
                                    <Trash2Icon />
                                </Button>
                            </RemoveMethod>
                        </span>
                    </TooltipLabeled>
                </>
            }
        />
    )
}

function useLastActive() {
    const t = useTranslations('account.security.sessions')
    const locale = useLocale()
    return ({ activeNow, lastActiveAt }: SecuritySession): string => {
        if (activeNow || !lastActiveAt) return t('activeNow')
        if (Date.now() - new Date(lastActiveAt).getTime() >= WEEK_MS) return t('lastActiveOn', { date: shortDate(lastActiveAt, locale) })
        return t('lastActive', { ago: timeAgo(lastActiveAt, locale) })
    }
}

function BackupCodesRow({ left, busy, onNewCodes }: { left: number; busy: boolean; onNewCodes: () => void }) {
    const t = useTranslations('account.security.backup')
    const few = left <= FEW_BACKUP_CODES
    return (
        <PanelRow
            icon={few ? AlertTriangleIcon : ShieldCheckIcon}
            title={t('title')}
            description={few ? <span className="text-warning">{t('few', { left, total: BACKUP_CODE_COUNT })}</span> : t('left', { left, total: BACKUP_CODE_COUNT })}
            actions={
                <ConfirmDialog title={t('newTitle')} description={t('newDescription')} confirmLabel={t('newCodes')} confirmVariant="default" pending={busy} onConfirm={onNewCodes}>
                    <Button type="button" variant={few ? 'default' : 'outline'} size="sm" loading={busy}>
                        {t('newCodes')}
                    </Button>
                </ConfirmDialog>
            }
        />
    )
}

function SessionRow({ session, busy, onSignOut }: { session: SecuritySession; busy: boolean; onSignOut: () => void }) {
    const t = useTranslations('account.security.sessions')
    const deviceLabel = useDeviceLabel()
    const lastActive = useLastActive()
    return (
        <PanelRow
            icon={isPhone(session.device) ? Smartphone : MonitorIcon}
            title={deviceLabel(session.device)}
            description={lastActive(session)}
            actions={
                session.current ? (
                    <Badge size="xs" tone="brand">
                        {t('thisDevice')}
                    </Badge>
                ) : (
                    <Button type="button" variant="outline" size="sm" loading={busy} onClick={onSignOut}>
                        {t('signOut')}
                    </Button>
                )
            }
        />
    )
}

export function SecurityPanel({ security, addPasskeyUnavailable, busy = null, password, onSetUpApp, onAddPasskey, onRenamePasskey, onRemoveMethod, onNewCodes, onSignOutSession, onSignOutOthers }: SecurityPanelProps) {
    const t = useTranslations('account.security')
    const locale = useLocale()
    if (!security) {
        return (
            <div className="px-1 py-2">
                <SkeletonPanelRows rows={5} lines={2} leading />
            </div>
        )
    }

    const { app, passkeys, backupCodesLeft, sessions } = security
    const methodCount = (app ? 1 : 0) + passkeys.length
    const on = methodCount > 0
    const others = sessions.filter(session => !session.current)

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-5 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            {password && (
                <PanelSection label={t('password.title')}>
                    <PanelList>
                        <PanelRow
                            icon={LockIcon}
                            title={t('password.title')}
                            description={password.changedAt ? t('password.changed', { date: timeAgo(password.changedAt, locale) }) : t('password.notSet')}
                            actions={
                                <Button type="button" variant="outline" size="sm" onClick={password.onSet}>
                                    {password.changedAt ? t('password.change') : t('password.set')}
                                </Button>
                            }
                        />
                    </PanelList>
                </PanelSection>
            )}

            <PanelSection
                label={t('twoStep')}
                description={on ? t('onHint') : t('offHint')}
                aside={
                    <Badge size="xs" tone={on ? 'green' : 'neutral'}>
                        {on ? t('on') : t('off')}
                    </Badge>
                }
            >
                <AnimatedSize>
                    <PanelList>
                        <PanelRow
                            icon={LockKeyholeIcon}
                            title={t('app.title')}
                            description={app ? t('app.added', { date: shortDate(app.createdAt, locale) }) : t('app.description')}
                            actions={
                                app ? (
                                    <RemoveMethod title={t('app.removeTitle')} lastMethod={methodCount === 1} busy={busy === app.id} onConfirm={() => onRemoveMethod(app.id)}>
                                        <Button type="button" variant="outline" size="sm" loading={busy === app.id}>
                                            {t('remove')}
                                        </Button>
                                    </RemoveMethod>
                                ) : (
                                    <Button type="button" variant="outline" size="sm" loading={busy === 'app'} onClick={onSetUpApp}>
                                        {t('app.setUp')}
                                    </Button>
                                )
                            }
                        />
                        <PanelRow
                            icon={KeyIcon}
                            title={t('passkeys.title')}
                            description={t('passkeys.description')}
                            actions={
                                <TooltipDisabledReason reason={addPasskeyUnavailable}>
                                    <Button type="button" variant="outline" size="sm" disabled={!!addPasskeyUnavailable} loading={busy === 'passkey'} onClick={onAddPasskey}>
                                        <PlusIcon />
                                        {t('passkeys.add')}
                                    </Button>
                                </TooltipDisabledReason>
                            }
                        />
                        {passkeys.map(passkey => (
                            <PasskeyItem key={passkey.id} passkey={passkey} lastMethod={methodCount === 1} busy={busy === passkey.id} onRename={() => onRenamePasskey(passkey)} onRemove={() => onRemoveMethod(passkey.id)} />
                        ))}
                        {on && backupCodesLeft !== null && <BackupCodesRow left={backupCodesLeft} busy={busy === 'codes'} onNewCodes={onNewCodes} />}
                    </PanelList>
                </AnimatedSize>
            </PanelSection>

            <PanelSection
                label={t('sessions.title')}
                aside={
                    others.length > 0 && (
                        <ConfirmDialog
                            title={t('sessions.signOutOthersTitle')}
                            description={t('sessions.signOutOthersDescription')}
                            confirmLabel={t('sessions.signOutOthers')}
                            pending={busy === 'others'}
                            onConfirm={onSignOutOthers}
                        >
                            <Button type="button" variant="ghost" size="sm" className="-me-2" loading={busy === 'others'}>
                                <LogOutIcon />
                                {/* On a phone the icon stands alone, so the section's title keeps its line. */}
                                <span className="max-sm:sr-only">{t('sessions.signOutOthers')}</span>
                            </Button>
                        </ConfirmDialog>
                    )
                }
            >
                <PanelList>
                    {sessions.map(session => (
                        <SessionRow key={session.id} session={session} busy={busy === session.id} onSignOut={() => onSignOutSession(session.id)} />
                    ))}
                </PanelList>
            </PanelSection>
        </div>
    )
}
