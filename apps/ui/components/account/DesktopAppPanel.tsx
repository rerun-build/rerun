'use client'

import { ShortcutRecorder } from '@/components/account/ShortcutRecorder'
import { useDesktopSettings } from '@/components/account/useDesktopSettings'
import { LinkTargetField } from '@/components/desktop-shell/browser/LinkTargetField'
import { useHasChiefOfStaff } from '@/components/foreman/useHasChiefOfStaff'
import { Button } from '@/components/ui/button'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { desktopAppName, desktopShell } from '@/lib/desktop-shell/client'
import { ExternalLinkIcon, KeyboardIcon, LogInIcon, MicIcon, MonitorIcon, PanelRightIcon, PowerIcon, RefreshCwIcon, Volume2 } from '@/lib/icons'
import type { DesktopSettings, DesktopShellApi, DesktopUpdateState, QuickAskShortcutKind } from '@rerun/contracts'
import { PanelList, PanelSection, SkeletonPanelRows } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

type GroupProps = { shell: DesktopShellApi; settings: DesktopSettings; change: (patch: Partial<DesktopSettings>) => Promise<void> }

// The desktop app's own settings, in the desktop app only. A group with nothing to set on this computer is left out.
export function DesktopAppPanel() {
    const t = useTranslations('desktopShell.settings')
    const { shell, settings, setSettings, change } = useDesktopSettings()
    const chiefOfStaff = useHasChiefOfStaff()

    if (!shell) return null
    if (!settings) return <SkeletonPanelRows rows={4} className="p-0" />

    const group = { shell, settings, change }
    return (
        <>
            <PanelSection label={t('general')}>
                <PanelList>
                    <GeneralRows {...group} />
                </PanelList>
            </PanelSection>
            {/* Quick ask speaks to the Chief of Staff, which an organization's workspace has only once the organization gave it. */}
            {chiefOfStaff && <QuickAskGroup {...group} onSettings={setSettings} />}
            <ScreenGroup {...group} />
        </>
    )
}

function GeneralRows({ shell, settings, change }: GroupProps) {
    const t = useTranslations('desktopShell.settings')
    return (
        <>
            <PanelToggle id="desktop-open-at-login" icon={LogInIcon} title={t('openAtLogin')} checked={settings.openAtLogin} onCheckedChange={openAtLogin => void change({ openAtLogin })} />
            {shell.platform !== 'mac' && <PanelToggle id="desktop-close-to-tray" icon={PowerIcon} title={t('closeToTray')} description={t('closeToTrayHint')} checked={settings.closeToTray} onCheckedChange={closeToTray => void change({ closeToTray })} />}
            {settings.linkTarget !== undefined && <LinkTargetField icon={ExternalLinkIcon} value={settings.linkTarget} onChange={linkTarget => void change({ linkTarget })} />}
            <UpdateRow version={shell.version} />
        </>
    )
}

function UpdateRow({ version }: { version: string }) {
    const t = useTranslations('desktopShell.settings')
    const updates = desktopShell('update')
    const [update, setUpdate] = useState<DesktopUpdateState>({ status: 'idle' })

    useEffect(() => {
        if (!updates) return
        void updates.update.getState().then(setUpdate)
        return updates.update.onState(setUpdate)
    }, [updates])

    const line = update.status === 'downloading' ? t('downloading', { percent: update.percent }) : update.status === 'checking' ? t('checking') : update.status === 'error' ? t('updateFailed') : t('version', { app: desktopAppName(), version })
    return (
        <PanelRow
            icon={RefreshCwIcon}
            title={t('updates')}
            description={line}
            actions={
                update.status === 'ready' ? (
                    <Button size="sm" onClick={() => updates?.update.install()}>
                        {t('restart', { version: update.version })}
                    </Button>
                ) : (
                    <Button size="sm" variant="outline" disabled={!updates || update.status === 'checking' || update.status === 'downloading'} onClick={() => updates?.update.check()}>
                        {t('check')}
                    </Button>
                )
            }
        />
    )
}

function QuickAskGroup({ shell, settings, change, onSettings }: GroupProps & { onSettings: (settings: DesktopSettings) => void }) {
    const t = useTranslations('desktopShell.settings')
    const textShortcut = desktopShell('quickAskShortcut')
    const voiceShortcut = desktopShell('quickAskVoiceShortcut')
    const defaultShortcut = shell.platform === 'mac' ? '⌘⇧Space' : 'Ctrl+Shift+Space'

    const recorder = (kind: QuickAskShortcutKind, id: string, value: string | null | undefined) => (
        <ShortcutRecorder
            id={id}
            allowDoubleControl={!!desktopShell('quickAskDoubleControl')}
            value={value ?? null}
            platform={shell.platform}
            onRecordingChange={recording => shell.quickAsk.pauseShortcuts(recording)}
            onChange={async accelerator => {
                const result = await shell.quickAsk.setShortcut(kind, accelerator)
                onSettings(result.settings)
                return result.status
            }}
        />
    )

    return (
        <PanelSection label={t('quickAsk')} description={t('quickAskHint')}>
            <PanelList>
                {textShortcut ? (
                    <PanelRow icon={KeyboardIcon} title={t('quickAskText')} actions={recorder('text', 'desktop-quick-ask', settings.quickAskShortcut)} />
                ) : (
                    <PanelToggle id="desktop-quick-ask" icon={KeyboardIcon} title={t('quickAskText')} description={defaultShortcut} checked={settings.quickAsk} onCheckedChange={quickAsk => void change({ quickAsk })} />
                )}
                {voiceShortcut && <PanelRow icon={MicIcon} title={t('quickAskVoice')} actions={recorder('voice', 'desktop-quick-ask-voice', settings.quickAskVoiceShortcut)} />}
            </PanelList>
        </PanelSection>
    )
}

function ScreenGroup({ settings, change }: GroupProps) {
    const t = useTranslations('desktopShell.settings')
    const { coworkerDock, notchIsland, notchIslandSounds } = settings
    if (coworkerDock === undefined && notchIsland === undefined) return null

    return (
        <PanelSection label={t('onScreen')}>
            <PanelList>
                {coworkerDock !== undefined && <PanelToggle id="desktop-coworker-dock" title={t('coworkerDock')} icon={PanelRightIcon} description={t('coworkerDockHint')} checked={coworkerDock} onCheckedChange={next => void change({ coworkerDock: next })} />}
                {notchIsland !== undefined && (
                    <PanelToggle id="desktop-notch-island" title={t('notchIsland')} icon={MonitorIcon} description={t('notchIslandHint')} checked={notchIsland} onCheckedChange={next => void change({ notchIsland: next })}>
                        {notchIslandSounds !== undefined && (
                            <PanelList className="bg-background/60">
                                <PanelToggle id="desktop-notch-island-sounds" icon={Volume2} title={t('notchIslandSounds')} checked={notchIslandSounds} onCheckedChange={next => void change({ notchIslandSounds: next })} />
                            </PanelList>
                        )}
                    </PanelToggle>
                )}
            </PanelList>
        </PanelSection>
    )
}
