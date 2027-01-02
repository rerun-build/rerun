'use client'

import { remoteHandleFromName, type DesktopRemoteComputerState, type DesktopRemoteLink } from '@rerun/contracts'
import { formatList } from '@rerun/i18n/format'
import { BorderBeam } from '@rerun/ui'
import { Appear } from '@rerun/ui/motion'
import { GlassStatus, PanelList, PanelRow, PanelSection, PanelToggle, Skeleton, Stripes } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { useSession } from '@/supabase/session/SessionProvider'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'
import { activeLinks, linkedAnywhere, linkHere } from '@/lib/computers/this-computer'
import type { ComputerStatus } from '@/lib/computers/types'
import { desktopShell } from '@/lib/desktop-shell/client'
import { CheckIcon, ChevronRightIcon, ExternalLinkIcon, FolderIcon, MonitorIcon, MousePointer2Icon, PauseIcon, PlusIcon } from '@/lib/icons'

import { AdminCommandsSetting } from './AdminCommands'
import { MacApps } from './MacApps'
import { ComputerHandle, ComputerNote, ComputerStatusBadge, OsTile } from './ComputerBits'
import { desktopRefusal, remoteComputerShell, useLinkThisComputer, useThisComputer, type RemoteComputerShell } from './link-this-computer'
import { TerminalSetting } from './terminal/TerminalSetting'

const BRAND_STRIPES = 'color-mix(in oklab, var(--color-brand) 6%, transparent)'

const SCREEN_PERMISSIONS = ['screenRecording', 'accessibility'] as const

function PermissionRow({ permission, granted, onOpen }: { permission: (typeof SCREEN_PERMISSIONS)[number]; granted: boolean; onOpen: () => void }) {
    const t = useTranslations('computers.thisComputer.screen')
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-lg bg-background/60 px-3 py-2 text-xs">
            <div className="min-w-40 flex-1">
                <p className="font-medium text-foreground">{t(`${permission}.label`)}</p>
                <p className="text-muted-foreground">{t(`${permission}.why`)}</p>
            </div>
            {granted ? (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                    <GlassStatus />
                    {t('allowed')}
                </span>
            ) : (
                <Button size="xs" variant="outline" onClick={onOpen}>
                    {t('openSettings')}
                    <ExternalLinkIcon className="size-3" />
                </Button>
            )}
        </div>
    )
}

// Whether the app this page runs in can switch Screen control on for this computer: an app that ships
// the native helper, on a screen it can drive.
function canSetScreenHere(state: DesktopRemoteComputerState, shell: RemoteComputerShell): boolean {
    return !!state.screen && !!shell.setScreen && !!desktopShell('remoteScreen')
}

// Screen control is switched on only on the computer itself, never from the web: macOS asks for its two
// permissions, and coworkers are refused until both are on. Windows asks for none.
function ScreenControlSetting({ state, shell }: { state: DesktopRemoteComputerState; shell: RemoteComputerShell }) {
    const t = useTranslations('computers.thisComputer.screen')
    const screen = state.screen
    if (!screen || !canSetScreenHere(state, shell)) return null
    const asksPermissions = state.machine.os === 'mac'
    const missing = SCREEN_PERMISSIONS.some(permission => !screen.permissions[permission])
    return (
        <PanelToggle icon={MousePointer2Icon} title={t('label')} description={t('hint')} checked={screen.enabled} onCheckedChange={enabled => void shell.setScreen?.(enabled)} data-testid="computer-screen">
            {asksPermissions && (
                <div className="space-y-1.5">
                    {SCREEN_PERMISSIONS.map(permission => (
                        <PermissionRow key={permission} permission={permission} granted={screen.permissions[permission]} onOpen={() => void shell.openScreenPermission?.(permission)} />
                    ))}
                    {missing && <p className="text-xs text-muted-foreground">{t('missing')}</p>}
                </div>
            )}
        </PanelToggle>
    )
}

// Off until it is switched on here, in a desktop app recent enough to open one on this system.
function TerminalHere({ state, shell }: { state: DesktopRemoteComputerState; shell: RemoteComputerShell }) {
    const { setTerminal } = shell
    if (!state.terminal || !setTerminal) return null
    return <TerminalSetting enabled={state.terminal.enabled} onEnabledChange={enabled => void setTerminal(enabled)} />
}

// Admin commands, where the app can keep a sudo password: macOS and Linux with a keychain, in a
// desktop app recent enough to offer them.
function AdminCommandsHere({ state, shell }: { state: DesktopRemoteComputerState; shell: RemoteComputerShell }) {
    const { setAdmin, saveAdminPassword, forgetAdminPassword, setAdminRemote } = shell
    if (!state.admin || !setAdmin || !saveAdminPassword || !forgetAdminPassword) return null
    return (
        <AdminCommandsSetting
            enabled={state.admin.enabled}
            onEnabledChange={enabled => void setAdmin(enabled)}
            passwordSaved={state.admin.passwordSaved}
            onSavePassword={async password => (await saveAdminPassword(password)).ok}
            onForgetPassword={() => void forgetAdminPassword()}
            remote={setAdminRemote && { allowed: state.admin.remoteAllowed === true, onAllowedChange: allowed => void setAdminRemote(allowed) }}
        />
    )
}

// The apps of this Mac coworkers may use, where the desktop app is recent enough to lend them.
function MacAppsHere({ state, shell }: { state: DesktopRemoteComputerState; shell: RemoteComputerShell }) {
    const { setMacApp, openMacAppPermission } = shell
    if (state.machine.os !== 'mac' || !state.macApps || !setMacApp || !openMacAppPermission) return null
    return <MacApps apps={state.macApps} onEnabledChange={(app, enabled) => void setMacApp(app, enabled)} onOpenPermission={permission => void openMacAppPermission(permission)} />
}

function statusOf(link: DesktopRemoteLink, state: DesktopRemoteComputerState): ComputerStatus {
    if (link.status !== 'online') return 'offline'
    if (state.paused) return 'paused'
    return state.runningJobs > 0 ? 'busy' : 'online'
}

function workspacesOf(state: DesktopRemoteComputerState, locale: string): string {
    return formatList(
        activeLinks(state).map(link => link.workspaceName),
        locale,
    )
}

// The striped row that offers to link the computer the app runs on. Lent to another workspace only, it
// also opens this computer's settings, which hold wherever it is linked.
export function ThisComputerLinkRow({ state, onOpen, onLinked }: { state: DesktopRemoteComputerState; onOpen?: () => void; onLinked: () => Promise<void> | void }) {
    const t = useTranslations('computers.thisComputer')
    const locale = useLocale()
    const [linking, setLinking] = useState(false)
    return (
        <div className="relative overflow-hidden rounded-xl">
            <Stripes fade="right" color={BRAND_STRIPES} />
            <PanelRow
                className="relative"
                onClick={onOpen}
                leading={<OsTile os={state.machine.os} />}
                title={state.machine.suggestedName}
                description={linkedAnywhere(state) ? t('linkedElsewhere', { workspaces: workspacesOf(state, locale) }) : t('offer')}
                actions={
                    <>
                        <Button
                            size="xs"
                            onClick={event => {
                                event.stopPropagation()
                                setLinking(true)
                            }}
                        >
                            <PlusIcon className="size-3" />
                            {t('link')}
                        </Button>
                        {onOpen && <ChevronRightIcon className="ms-1 size-4 text-muted-foreground" />}
                    </>
                }
            />
            <BorderBeam pattern="arcs" tone="brand" />
            <LinkComputerDialog open={linking} onOpenChange={setLinking} state={state} onLinked={onLinked} />
        </div>
    )
}

// What this computer lends, set on the computer itself and the same for every workspace it is linked to.
function ThisComputerSettings({ state, shell }: { state: DesktopRemoteComputerState; shell: RemoteComputerShell }) {
    const t = useTranslations('computers.thisComputer')
    const locale = useLocale()
    return (
        <Appear initial={false} show={linkedAnywhere(state)} className="space-y-6">
            {!state.secureStorage && <ComputerNote>{t('noKeychain')}</ComputerNote>}
            <PanelSection label={t('lends')} description={activeLinks(state).length > 1 ? t('everywhere', { workspaces: workspacesOf(state, locale) }) : undefined}>
                <PanelList>
                    <PanelToggle icon={PauseIcon} title={t('pause')} description={t('pauseHint')} checked={state.paused} onCheckedChange={paused => void shell.setPaused(paused)} data-testid="computer-pause" />
                    <ScreenControlSetting state={state} shell={shell} />
                    <TerminalHere state={state} shell={shell} />
                    <AdminCommandsHere state={state} shell={shell} />
                    <PanelRow
                        icon={FolderIcon}
                        title={t('folder')}
                        description={<span dir="ltr" className="break-all">{state.workDir}</span>}
                        actions={
                            <Button size="sm" variant="outline" onClick={() => void shell.chooseWorkDir()}>
                                {t('changeFolder')}
                            </Button>
                        }
                    />
                </PanelList>
            </PanelSection>
            <MacAppsHere state={state} shell={shell} />
        </Appear>
    )
}

// The workspaces this computer is linked to, each cut from here whichever one the app has open.
function ThisComputerLinks({ state, shell }: { state: DesktopRemoteComputerState; shell: RemoteComputerShell }) {
    const t = useTranslations('computers.thisComputer')
    const errorText = useErrorText()
    const [unlinking, setUnlinking] = useState<DesktopRemoteLink | null>(null)
    const [busy, setBusy] = useState(false)

    const unlink = async () => {
        if (!unlinking) return
        setBusy(true)
        try {
            await shell.unlink(unlinking.computerId)
            setUnlinking(null)
        } catch (err) {
            toast.error(errorText(desktopRefusal(err)))
        } finally {
            setBusy(false)
        }
    }

    return (
        <>
            <Appear initial={false} show={linkedAnywhere(state)}>
                <PanelSection label={t('linkedTo')}>
                    <AnimatedSize>
                        <PanelList>
                            {activeLinks(state).map(link => (
                                <PanelRow
                                    key={link.computerId}
                                    title={<span dir="auto" className="block truncate">{link.workspaceName}</span>}
                                    description={<ComputerHandle handle={link.handle} />}
                                    actions={
                                        <>
                                            {link.status === 'connecting' ? <Skeleton className="h-4 w-14 rounded-full" /> : <ComputerStatusBadge status={statusOf(link, state)} jobs={state.runningJobs} />}
                                            <Button size="xs" variant="outline" className="ms-2" aria-label={t('unlinkFrom', { workspace: link.workspaceName })} onClick={() => setUnlinking(link)}>
                                                {t('unlinkConfirm')}
                                            </Button>
                                        </>
                                    }
                                />
                            ))}
                        </PanelList>
                    </AnimatedSize>
                </PanelSection>
            </Appear>
            <ConfirmDialog
                open={unlinking !== null}
                onOpenChange={open => !open && setUnlinking(null)}
                title={t('unlinkTitle')}
                description={t('unlinkBody', { workspace: unlinking?.workspaceName ?? '' })}
                confirmLabel={t('unlinkConfirm')}
                pending={busy}
                onConfirm={() => void unlink()}
            />
        </>
    )
}

// This computer on a settings page of its own: where it is linked, then what it lends.
export function ThisComputerSection() {
    const state = useThisComputer()
    const { workspace } = useSession()
    const shell = remoteComputerShell()
    if (!shell) return null
    if (!state || !workspace) return <Skeleton className="h-16 w-full" />
    return (
        <div className="space-y-6">
            <Appear preset="collapse" initial={false} show={!linkHere(state, workspace.id)}>
                <ThisComputerLinkRow state={state} onLinked={() => {}} />
            </Appear>
            <ThisComputerLinks state={state} shell={shell} />
            <ThisComputerSettings state={state} shell={shell} />
        </div>
    )
}

// The short form opened by "Link". The name comes first: its handle is what people type in the chat.
function LinkComputerDialog({ open, onOpenChange, state, onLinked }: { open: boolean; onOpenChange: (open: boolean) => void; state: DesktopRemoteComputerState; onLinked: () => Promise<void> | void }) {
    const t = useTranslations('computers.linkDialog')
    const linkThisComputer = useLinkThisComputer(state)
    const [name, setName] = useState(state.machine.suggestedName)
    const [pending, setPending] = useState(false)
    const handle = remoteHandleFromName(name) || 'computer'

    const submit = async () => {
        setPending(true)
        const linked = await linkThisComputer(name).finally(() => setPending(false))
        if (!linked) return
        toast.success(t('linked', { handle: linked.handle }))
        onOpenChange(false)
        await onLinked()
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeaderBar icon={MonitorIcon} title={t('title')} description={t('description')} />
                <form
                    className="space-y-4 p-4"
                    onSubmit={event => {
                        event.preventDefault()
                        void submit()
                    }}
                >
                    <Input id="link-computer-name" label={t('name')} value={name} maxLength={100} onChange={event => setName(event.target.value)} autoFocus />
                    <p className="-mt-2 text-xs text-muted-foreground">{t.rich('handle', { handle: () => <ComputerHandle handle={handle} /> })}</p>
                    <ul className="space-y-1.5 text-xs text-muted-foreground">
                        <Bullet>{t('everyone')}</Bullet>
                        <Bullet>{t('approval')}</Bullet>
                        <Bullet>{t('pauseAnyTime')}</Bullet>
                    </ul>
                </form>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>
                        {t('cancel')}
                    </Button>
                    <Button disabled={pending || !name.trim()} onClick={() => void submit()}>
                        {t('link')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

function Bullet({ children }: { children: ReactNode }) {
    return (
        <li className="flex items-start gap-2">
            <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            <span>{children}</span>
        </li>
    )
}
