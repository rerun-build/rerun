import { AppState, Platform } from 'react-native'

import { translatorFor } from '@/i18n/translator'
import { pushAvailable, pushPermission, settledPushSync } from '@/notifications/push'

import { clearRoster, finaleOf, readRoster, rosterOf, saveRoster, withDrawnFaces } from './activity-roster'
import CrewActivity from './CrewActivity'
import type { CrewWidgetProps } from './crew-props'
import { LiveUpdate } from './live-update'

// Left this long without news, the Live Activity goes stale and its clock stops: a phone woken by no push
// (force-quit, Low Power Mode, a push iOS held back) would otherwise count until the app is opened (RER-1609).
const STALE_AFTER_MS = 20 * 60 * 1000

// At a cold launch the crew is read while the hub has not yet said whether this phone rings.
const PUSH_SYNC_WAIT_MS = 5_000

// What the live surface (the Live Activity on iOS, the Live Update on Android) should do with the crew
// the app just read: one for the whole crew, up while someone works or waits, gone once nobody does.
// It starts with the app in the foreground only, which iOS requires and Android follows so that it
// never appears out of nowhere; the background refresh of a push can update or end it. So it never
// starts on a phone no push can wake: nothing would ever end it.
export type ActivityStep = 'start' | 'update' | 'end' | 'none'

export function activityStepOf(props: CrewWidgetProps, running: boolean, foreground: boolean, wakeable: boolean): ActivityStep {
    const live = props.members.some(member => member.state === 'working' || member.state === 'waiting')
    if (!live) return running ? 'end' : 'none'
    if (running) return 'update'
    return foreground && wakeable ? 'start' : 'none'
}

// Push not allowed, or turned off for this workspace, once the sync on its way has answered. A phone with no
// token to tell (a simulator, a sync that failed or never answered) counts as wakeable, and so does one on a
// server of the person's own, which sends no push at all.
async function wakeable(): Promise<boolean> {
    if (!pushAvailable) return true
    if ((await pushPermission()) !== 'granted') return false
    return (await settledPushSync(PUSH_SYNC_WAIT_MS)).on !== false
}

async function stepOf(props: CrewWidgetProps, running: boolean): Promise<ActivityStep> {
    const foreground = AppState.currentState === 'active'
    return activityStepOf(props, running, foreground, running || !foreground || (await wakeable()))
}

// Android 16 shows the chip in the status bar only while someone waits, and only a few characters of it.
async function syncLiveUpdate(props: CrewWidgetProps): Promise<void> {
    if (!LiveUpdate) return
    const step = await stepOf(props, await LiveUpdate.isShowing())
    if (step === 'end') return LiveUpdate.end()
    if (step === 'none') return
    const focus = props.members[0]
    const asking = focus?.state === 'waiting'
    await LiveUpdate.show(
        { title: asking ? props.asksLine : (focus?.name ?? props.headline), text: [focus?.line, props.othersLine].filter(Boolean).join(' · '), chip: asking ? props.needsYouLabel : null, url: focus?.url ?? 'rerun://' },
        translatorFor('mobileSettings')('notifications.channels.crew.name')
    )
}

// Taken down at once, without the closing state a crew that finished leaves on the lock screen.
export async function endCrewActivity(): Promise<void> {
    try {
        if (Platform.OS === 'android') await LiveUpdate?.end()
        if (Platform.OS === 'ios') {
            await Promise.all(CrewActivity.getInstances().map(instance => instance.end('immediate')))
            clearRoster()
        }
    } catch (error) {
        console.warn('[live activity] not ended', error)
    }
}

export async function syncCrewActivity(props: CrewWidgetProps): Promise<void> {
    if (Platform.OS === 'android') return syncLiveUpdate(props).catch(error => console.warn('[live update] not updated', error))
    if (Platform.OS !== 'ios') return
    try {
        const [current, ...strays] = CrewActivity.getInstances()
        await Promise.all(strays.map(stray => stray.end('immediate')))
        const step = await stepOf(props, Boolean(current))
        const staleDate = new Date(Date.now() + STALE_AFTER_MS)
        if (step === 'start') {
            CrewActivity.start(props, 'rerun://', staleDate)
            await saveRoster(rosterOf([], props.members))
        }
        if (step === 'update') {
            await current?.update(props, staleDate)
            await saveRoster(rosterOf(await readRoster(), props.members))
        }
        // The closing state keeps the crew it showed, each one done or stopped, rather than an empty banner.
        if (step === 'end') {
            await current?.end('default', withDrawnFaces(finaleOf(props, await readRoster(), translatorFor('mobileHome'))))
            clearRoster()
        }
    } catch (error) {
        // Turned off in Settings, or the system's budget of activities is spent: the widgets still show it.
        console.warn('[live activity] not updated', error)
    }
}
