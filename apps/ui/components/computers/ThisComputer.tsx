'use client'

import { remoteHandleFromName, type DesktopRemoteComputerState, type DesktopRemoteLink } from '@rerun/contracts'
import { BorderBeam } from '@rerun/ui'
import { GlassStatus, PanelList, PanelRow, PanelSection, PanelToggle, Skeleton, Stripes } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { useSession } from '@/supabase/session/SessionProvider'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useErrorText } from '@/hooks/useErrorText'
import type { ComputerStatus } from '@/lib/computers/types'
import { desktopShell } from '@/lib/desktop-shell/client'
import { CheckIcon, ExternalLinkIcon, FolderIcon, MonitorIcon, MousePointer2Icon, PauseIcon, PlusIcon } from '@/lib/icons'

import { AdminCommandsSetting } from './AdminCommands'
import { MacApps } from './MacApps'
import { ComputerHandle, ComputerNote, ComputerStatusBadge, OsTile } from './ComputerBits'
import { desktopRefusal, remoteComputerShell, useLinkThisComputer, useThisComputer, type RemoteComputerShell } from './link-this-computer'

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
// the native helper, on a Mac or a Windows PC.
export function canSetScreenHere(state: DesktopRemoteComputerState, shell: RemoteComputerShell): boolean {
    return !!state.screen && !!shell.setScreen && !!desktopShell('remoteScreen')
}

// Screen control is switched on only on the computer itself, never from the web: macOS asks for its two
// permissions, and coworkers are refused until both are on. Windows asks for none.
export function ScreenControlSetting({ state, shell }: { state: DesktopRemoteComputerState; shell: RemoteComputerShell }) {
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

// Admin commands, where the app can keep a sudo password: macOS and Linux with a keychain, in a
// desktop app recent enough to offer them.
function AdminCommandsHere({ state, shell }: { state: DesktopRemoteComputerState; shell: RemoteComputerShell }) {
    const { setAdmin, saveAdminPassword, forgetAdminPassword } = shell
    if (!state.admin || !setAdmin || !saveAdminPassword || !forgetAdminPassword) return null
    return (
        <AdminCommandsSetting
            enabled={state.admin.enabled}
            onEnabledChange={enabled => void setAdmin(enabled)}
            passwordSaved={state.admin.passwordSaved}
            onSavePassword={async password => (await saveAdminPassword(password)).ok}
            onForgetPassword={() => void forgetAdminPassword()}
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

// The striped row of the Computers dialog that offers to link the computer the app runs on. It says
// whether this workspace already has it, for the list to leave it out.
export function ThisComputerLinkRow({ onLinkedChange, onLinked }: { onLinkedChange: (linked: boolean) => void; onLinked: () => Promise<void> | void }) {
    const t = useTranslations('computers.thisComputer')
    const state = useThisComputer()
    const { workspace } = useSession()
    const [linking, setLinking] = useState(false)
    const linked = state && workspace ? state.links.some(link => link.workspaceId === workspace.id && link.status !== 'revoked') : null

    useEffect(() => {
        if (linked !== null) onLinkedChange(linked)
    }, [linked, onLinkedChange])

    if (!state || linked !== false) return null
    return (
        <div className="relative overflow-hidden rounded-xl">
            <Stripes fade="right" color={BRAND_STRIPES} />
            <PanelRow
                className="relative"
                leading={<OsTile os={state.machine.os} />}
                title={state.machine.suggestedName}
                description={t('offer')}
                actions={
                    <Button size="xs" onClick={() => setLinking(true)}>
                        <PlusIcon className="size-3" />
                        {t('link')}
                    </Button>
                }
            />
            <BorderBeam pattern="arcs" tone="brand" />
            <LinkComputerDialog
                open={linking}
                onOpenChange={setLinking}
                state={state}
                onLinked={onLinked}
            />
        </div>
    )
}

// The Desktop tab of the account dialog, in the desktop app only: what this computer lends to the
// workspace, above the app's own settings.
export function ThisComputerSection() {
    const t = useTranslations('computers.thisComputer')
    const state = useThisComputer()
    const { workspace } = useSession()
    const [linking, setLinking] = useState(false)
    const [unlinking, setUnlinking] = useState<DesktopRemoteLink | null>(null)
    const [busy, setBusy] = useState(false)
    const errorText = useErrorText()
    const shell = remoteComputerShell()
    if (!shell) return null
    if (!state || !workspace) return <Skeleton className="h-16 w-full" />

    // A link of this computer to the workspace open in the app: one per workspace at most.
    const here = state.links.find(link => link.workspaceId === workspace.id && link.status !== 'revoked') ?? null
    const elsewhere = state.links.filter(link => link !== here && link.status !== 'revoked')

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
        <div className="space-y-6">
            <PanelSection label={t('heading')}>
                <PanelList>
                    {here ? (
                        <LinkRow link={here} state={state} />
                    ) : (
                        <PanelRow
                            leading={<OsTile os={state.machine.os} />}
                            title={state.machine.suggestedName}
                            description={t('offerLong')}
                            actions={
                                <Button size="sm" onClick={() => setLinking(true)}>
                                    <PlusIcon className="size-3.5" />
                                    {t('link')}
                                </Button>
                            }
                        />
                    )}
                    {elsewhere.map(link => (
                        <LinkRow key={link.computerId} link={link} state={state} />
                    ))}
                </PanelList>
            </PanelSection>

            {!state.secureStorage && state.links.length > 0 && <ComputerNote>{t('noKeychain')}</ComputerNote>}

            {state.links.length > 0 && (
                <>
                    <PanelList>
                        <PanelToggle icon={PauseIcon} title={t('pause')} description={t('pauseHint')} checked={state.paused} onCheckedChange={paused => void shell.setPaused(paused)} data-testid="computer-pause" />
                        <ScreenControlSetting state={state} shell={shell} />
                        <AdminCommandsHere state={state} shell={shell} />
                        <PanelRow
                            icon={FolderIcon}
                            title={t('folder')}
                            description={<span className="break-all">{state.workDir}</span>}
                            actions={
                                <Button size="sm" variant="outline" onClick={() => void shell.chooseWorkDir()}>
                                    {t('changeFolder')}
                                </Button>
                            }
                        />
                    </PanelList>
                    <MacAppsHere state={state} shell={shell} />
                    {here && (
                        <div>
                            <Button size="sm" variant="destructive" onClick={() => setUnlinking(here)}>
                                {t('unlink')}
                            </Button>
                        </div>
                    )}
                </>
            )}

            <LinkComputerDialog open={linking} onOpenChange={setLinking} state={state} onLinked={() => {}} />
            <ConfirmDialog
                open={unlinking !== null}
                onOpenChange={open => !open && setUnlinking(null)}
                title={t('unlinkTitle')}
                description={t('unlinkBody', { workspace: unlinking?.workspaceName ?? '' })}
                confirmLabel={t('unlinkConfirm')}
                pending={busy}
                onConfirm={() => void unlink()}
            />
        </div>
    )
}

function LinkRow({ link, state }: { link: DesktopRemoteLink; state: DesktopRemoteComputerState }) {
    const t = useTranslations('computers.thisComputer')
    return (
        <PanelRow
            leading={<OsTile os={state.machine.os} />}
            title={link.name}
            description={
                <>
                    <ComputerHandle handle={link.handle} /> {t('inWorkspace', { workspace: link.workspaceName })}
                </>
            }
            actions={link.status === 'connecting' ? <Skeleton className="h-4 w-14 rounded-full" /> : <ComputerStatusBadge status={statusOf(link, state)} jobs={state.runningJobs} />}
        />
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
