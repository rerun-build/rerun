'use client'

import { ThisComputerSection } from '@/components/computers/ThisComputer'
import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow, PanelToggle } from '@/components/ui/panel-row'
import { ShortcutRecorder } from '@/components/account/ShortcutRecorder'
import { LinkTargetField } from '@/components/desktop-shell/browser/LinkTargetField'
import { applyDesktopSettings } from '@/lib/desktop-shell/attention'
import { desktopAppName, desktopShell } from '@/lib/desktop-shell/client'
import { type DesktopSettings, type DesktopUpdateState, type QuickAskShortcutKind } from '@rerun/contracts'
import { SkeletonPanelRows } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { useHasChiefOfStaff } from '@/components/foreman/useHasChiefOfStaff'

// The desktop app's own settings, in the account dialog of the desktop app only.
export function DesktopAppPanel() {
    const t = useTranslations('desktopShell.settings')
    const shell = desktopShell('settings')
    const [settings, setSettings] = useState<DesktopSettings | null>(null)
    const [update, setUpdate] = useState<DesktopUpdateState>({ status: 'idle' })
    const chiefOfStaff = useHasChiefOfStaff()

    useEffect(() => {
        if (!shell) return
        void shell.settings.get().then(setSettings)
        const updates = desktopShell('update')
        if (!updates) return
        void updates.update.getState().then(setUpdate)
        return updates.update.onState(setUpdate)
    }, [shell])

    if (!shell) return null

    const change = async (patch: Partial<DesktopSettings>) => {
        setSettings((current) => (current ? { ...current, ...patch } : current))
        const next = await shell.settings.set(patch)
        setSettings(next)
        applyDesktopSettings(next)
    }

    const shortcutLabel = shell.platform === 'mac' ? '⌘⇧Space' : 'Ctrl+Shift+Space'
    const shortcuts = desktopShell('quickAskShortcut')
    const voiceShortcuts = desktopShell('quickAskVoiceShortcut')
    const doubleControl = !!desktopShell('quickAskDoubleControl')
    const quickAskShortcut = settings?.quickAskShortcut ?? null
    const quickAskVoiceShortcut = settings?.quickAskVoiceShortcut ?? null

    const changeShortcut = async (kind: QuickAskShortcutKind, accelerator: string | null) => {
        if (!shortcuts) return 'invalid' as const
        const result = await shortcuts.quickAsk.setShortcut(kind, accelerator)
        setSettings(result.settings)
        return result.status
    }
    const updates = desktopShell('update')
    const updateLine =
        update.status === 'downloading' ? t('downloading', { percent: update.percent }) : update.status === 'checking' ? t('checking') : update.status === 'error' ? t('updateFailed') : t('version', { app: desktopAppName(), version: shell.version })

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 py-5">
            {desktopShell('remoteComputer') && <ThisComputerSection />}
            {settings ? (
                <>
                    <PanelList>
                        <PanelToggle
                            id="desktop-open-at-login"
                            title={t('openAtLogin')}
                            description={shell.platform === 'mac' ? t('openAtLoginMac', { app: desktopAppName() }) : t('openAtLoginOther', { app: desktopAppName() })}
                            checked={settings.openAtLogin}
                            onCheckedChange={(openAtLogin) => void change({ openAtLogin })}
                        />
                        {/* Quick ask speaks to the Chief of Staff, which an organization's workspace has only once the organization gave it. */}
                        {chiefOfStaff &&
                            (shortcuts ? (
                                <PanelRow
                                    title={t('quickAsk')}
                                    description={quickAskShortcut ? t('quickAskOn') : t('quickAskOff')}
                                    actions={
                                        <ShortcutRecorder
                                            id="desktop-quick-ask"
                                            allowDoubleControl={doubleControl}
                                            value={quickAskShortcut}
                                            platform={shell.platform}
                                            onRecordingChange={(recording) => shortcuts.quickAsk.pauseShortcuts(recording)}
                                            onChange={(accelerator) => changeShortcut('text', accelerator)}
                                        />
                                    }
                                />
                            ) : (
                                <PanelToggle id="desktop-quick-ask" title={t('quickAsk')} description={t('quickAskHint', { shortcut: shortcutLabel })} checked={settings.quickAsk} onCheckedChange={(quickAsk) => void change({ quickAsk })} />
                            ))}
                        {chiefOfStaff && voiceShortcuts && (
                            <PanelRow
                                title={t('quickAskVoice')}
                                description={quickAskVoiceShortcut ? t('quickAskVoiceOn') : t('quickAskOff')}
                                actions={
                                    <ShortcutRecorder
                                        id="desktop-quick-ask-voice"
                                        allowDoubleControl={doubleControl}
                                        value={quickAskVoiceShortcut}
                                        platform={shell.platform}
                                        onRecordingChange={(recording) => voiceShortcuts.quickAsk.pauseShortcuts(recording)}
                                        onChange={(accelerator) => changeShortcut('voice', accelerator)}
                                    />
                                }
                            />
                        )}
                        {settings.coworkerDock !== undefined && <PanelToggle id="desktop-coworker-dock" title={t('coworkerDock')} description={t('coworkerDockHint')} checked={settings.coworkerDock} onCheckedChange={(coworkerDock) => void change({ coworkerDock })} />}
                        {settings.notchIsland !== undefined && <PanelToggle id="desktop-notch-island" title={t('notchIsland')} description={t('notchIslandHint')} checked={settings.notchIsland} onCheckedChange={(notchIsland) => void change({ notchIsland })} />}
                        {settings.notchIsland && settings.notchIslandSounds !== undefined && (
                            <PanelToggle id="desktop-notch-island-sounds" title={t('notchIslandSounds')} description={t('notchIslandSoundsHint')} checked={settings.notchIslandSounds} onCheckedChange={(notchIslandSounds) => void change({ notchIslandSounds })} />
                        )}
                        {settings.reduceMotionOnBattery !== undefined && (
                            <PanelToggle id="desktop-reduce-motion-on-battery" title={t('reduceMotionOnBattery')} description={t('reduceMotionOnBatteryHint')} checked={settings.reduceMotionOnBattery} onCheckedChange={(reduceMotionOnBattery) => void change({ reduceMotionOnBattery })} />
                        )}
                        {settings.animateWhenUnfocused !== undefined && (
                            <PanelToggle id="desktop-animate-when-unfocused" title={t('animateWhenUnfocused')} description={t('animateWhenUnfocusedHint')} checked={settings.animateWhenUnfocused} onCheckedChange={(animateWhenUnfocused) => void change({ animateWhenUnfocused })} />
                        )}
                        {shell.platform !== 'mac' && (
                            <PanelToggle id="desktop-close-to-tray" title={t('closeToTray')} description={t('closeToTrayHint', { app: desktopAppName() })} checked={settings.closeToTray} onCheckedChange={(closeToTray) => void change({ closeToTray })} />
                        )}
                        {settings.linkTarget !== undefined && <LinkTargetField value={settings.linkTarget} onChange={(linkTarget) => void change({ linkTarget })} />}
                    </PanelList>
                </>
            ) : (
                <SkeletonPanelRows rows={2} className="p-0" />
            )}
            <PanelRow
                title={t('updates')}
                description={updateLine}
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
        </div>
    )
}
