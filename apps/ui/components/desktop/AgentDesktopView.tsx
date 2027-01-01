'use client'

import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { FOREMAN_AGENT_ID, type DesktopApp } from '@rerun/contracts'
import { useIsMobile } from '@rerun/ui/primitives/use-is-mobile'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import { finishTakeoverAction, launchDesktopAppAction, startTakeoverAction } from '@/app/api/_actions/desktop.actions'
import { DesktopNotch } from '@/components/desktop/DesktopNotch'
import { NotchShell } from '@/components/desktop/NotchShell'
import { DesktopScreenLoader } from '@/components/desktop/DesktopScreenLoader'
import { DesktopTypingBar } from '@/components/desktop/DesktopTypingBar'
import { DesktopViewer, type DesktopViewerHandle } from '@/components/desktop/DesktopViewer'
import { TeachNotch } from '@/components/teach/TeachNotch'
import { TeachStage } from '@/components/teach/TeachStage'
import { TeachStepsColumn } from '@/components/teach/TeachStepsColumn'
import { useTeachReview } from '@/components/teach/useTeachReview'
import { useTeachSession } from '@/components/teach/useTeachSession'
import { DesktopDialog } from '@/components/dialogs/DesktopDialog'
import { Button } from '@/components/ui/button'
import { DialogClose } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { openDesktop } from '@/lib/desktop/open-desktop'
import { MonitorIcon, XIcon } from '@/lib/icons'
import { useForemanName } from '@/hooks/useForemanName'
import { useCanShowTask } from '@/hooks/useTaughtTasks'
import { useBoardStore } from '@/stores/board.store'
import { useDesktopStore, type TakeoverTarget } from '@/stores/desktop.store'

// Any touch screen, a tablet in desktop mode included: it announces a computer and a wide window.
const TOUCH_QUERY = '(pointer: coarse)'

type Screen = { status: 'loading' } | { status: 'live'; socketUrl: string; dock: boolean } | { status: 'error'; refusal: Refusal } | { status: 'disconnected' }

async function connect(agentId: string, takeover: TakeoverTarget | null): Promise<Screen> {
    if (takeover) {
        const started = await startTakeoverAction(agentId, takeover.url)
        if (!started.ok) return { status: 'error', refusal: started }
    }
    const opened = await openDesktop(agentId, 'drive')
    return opened.ok ? { status: 'live', socketUrl: opened.socketUrl, dock: opened.dock } : { status: 'error', refusal: opened }
}

// The screen of the agent whose sheet is open, in a dialog to drive it. Watching it happens in that
// agent's chat. It follows the sheet: another agent, or no sheet at all, closes it. The Chief of
// Staff has no sheet: its screen is opened from its column and stays until it is closed.
export function AgentDesktopView() {
    const t = useTranslations('desktop.session')
    const foremanName = useTranslations('workspaceView.foreman')('name', useForemanName())
    const agentId = useDesktopStore(s => s.agentId)
    const takeover = useDesktopStore(s => s.takeover)
    const close = useDesktopStore(s => s.close)
    const selectedAgentId = useBoardStore(s => s.selectedAgentId)
    const coworkerName = useBoardStore(s => s.agents.find(agent => agent.id === agentId)?.name)
    const agentName = agentId === FOREMAN_AGENT_ID ? foremanName : coworkerName

    useEffect(() => {
        if (agentId && agentId !== FOREMAN_AGENT_ID && selectedAgentId !== agentId) close()
    }, [agentId, selectedAgentId, close])

    return (
        <DesktopDialog
            open={!!agentId}
            onOpenChange={open => {
                if (!open) close()
            }}
            title={takeover ? takeover.reason : agentName ? t('title', { name: agentName }) : t('titleFallback')}
            description={takeover ? t('takeoverDescription') : t('description')}
        >
            {agentId && <DesktopSession key={`${agentId}:${takeover?.callId ?? 'desktop'}`} agentId={agentId} agentName={agentName ?? t('titleFallback')} takeover={takeover} />}
        </DesktopDialog>
    )
}

function DesktopSession({ agentId, agentName, takeover }: { agentId: string; agentName: string; takeover: TakeoverTarget | null }) {
    const t = useTranslations('desktop')
    const errorText = useErrorText()
    const handBack = useDesktopStore(s => s.handBack)
    const close = useDesktopStore(s => s.close)
    // Read once: what the view was opened for.
    const [teachRequest] = useState(() => useDesktopStore.getState().teach)
    const canTeach = useCanShowTask(takeover ? null : agentId)
    const { teaching, seconds, start, stop, discard } = useTeachSession(agentId, { sessionId: teachRequest?.sessionId })
    const { save, saving, ...review } = useTeachReview(agentId, teaching.phase === 'review' ? teaching.task : null)
    const [screen, setScreen] = useState<Screen>({ status: 'loading' })
    const [busy, setBusy] = useState(false)
    const [browsing, setBrowsing] = useState(false)
    const viewerRef = useRef<DesktopViewerHandle>(null)
    const touch = useIsMobile(TOUCH_QUERY)
    // Two clicks on Done would hand the browser back twice, and resume the run twice.
    const finishingRef = useRef(false)
    const browsingRef = useRef(false)

    useEffect(() => {
        let alive = true
        void connect(agentId, takeover).then(result => {
            if (alive) setScreen(result)
        })
        return () => {
            alive = false
            // A browser opened from the notch holds the agent's profile for as long as it is open, so
            // it closes with the view instead of being left to its fifteen-minute limit.
            if (browsingRef.current) void finishTakeoverAction(agentId)
        }
        // Mounted once per session: the parent remounts this component for another agent or takeover.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const reconnect = async () => {
        setScreen({ status: 'loading' })
        setScreen(await connect(agentId, takeover))
    }

    const run = async (action: () => Promise<{ ok: true } | { ok: false; error: string }>): Promise<boolean> => {
        setBusy(true)
        const result = await action()
        setBusy(false)
        if (!result.ok) toast.error(errorText(result))
        return result.ok
    }

    const openApp = (app: DesktopApp) => void run(() => launchDesktopAppAction(agentId, app))

    const toggleBrowser = async () => {
        const next = !browsing
        if (!(await run(() => (next ? startTakeoverAction(agentId) : finishTakeoverAction(agentId)))) && next) return
        browsingRef.current = next
        setBrowsing(next)
    }

    const paste = async () => {
        try {
            viewerRef.current?.paste(await navigator.clipboard.readText())
        } catch {
            toast.error(t('session.clipboardDenied'))
        }
    }

    const done = async () => {
        if (!takeover || finishingRef.current) return
        finishingRef.current = true
        setBusy(true)
        const result = await finishTakeoverAction(agentId, { keepOpen: true })
        setBusy(false)
        if (!result.ok) {
            finishingRef.current = false
            toast.error(errorText(result))
            return
        }
        handBack(takeover.callId, { url: result.url, open: result.open })
    }

    const onDisconnect = useCallback((reached: boolean) => setScreen(reached ? { status: 'disconnected' } : { status: 'error', refusal: { code: 'desktopUnreachable' } }), [])
    const live = screen.status === 'live'

    // The machine hands the browser it had opened from the notch over to the recording, and closes it after.
    const showTask = async (again?: string) => {
        if (!(await start({ again }))) return
        browsingRef.current = false
        setBrowsing(false)
    }

    const askedToTeach = useRef(!!teachRequest)
    useEffect(() => {
        if (!live || !askedToTeach.current) return
        askedToTeach.current = false
        void start({ again: teachRequest?.again })
    }, [live, start, teachRequest])

    const recording = teaching.phase === 'recording' || teaching.phase === 'ending'
    const reviewing = teaching.phase === 'review'

    const screenView = (
        <>
            {screen.status === 'loading' && <DesktopScreenLoader label={t('screen.connecting')} />}
            {screen.status === 'live' && <DesktopViewer ref={viewerRef} socketUrl={screen.socketUrl} onDisconnect={onDisconnect} />}
            {screen.status === 'error' && <EmptyState icon={MonitorIcon} title={t('screen.unavailable')} description={errorText(screen.refusal)} action={<RetryButton onClick={() => void reconnect()} label={t('session.tryAgain')} />} />}
            {screen.status === 'disconnected' && <EmptyState icon={MonitorIcon} title={t('screen.wentAway')} description={t('session.disconnectedDescription')} action={<RetryButton onClick={() => void reconnect()} label={t('session.reconnect')} />} />}
            {touch && live && !reviewing && <DesktopTypingBar disabled={busy} onType={text => viewerRef.current?.type(text)} onKey={(keysym, code) => viewerRef.current?.key(keysym, code)} />}
        </>
    )

    const notch = recording ? (
        <TeachNotch coworker={{ id: agentId, name: agentName }} seconds={seconds} disabled={teaching.phase === 'ending'} onStop={() => void stop()} onDiscard={() => void discard()} />
    ) : reviewing ? (
        <NotchShell>
            <DialogClose asChild>
                <Button aria-label={t('notch.close')} size="icon-sm" variant="ghost">
                    <XIcon className="size-4" />
                </Button>
            </DialogClose>
        </NotchShell>
    ) : (
        <DesktopNotch
            launchers={screen.status === 'live' && !screen.dock}
            browsing={browsing}
            browserLockedReason={takeover ? t('session.takeoverHoldsBrowser') : undefined}
            disabled={!live || busy || teaching.phase === 'starting'}
            takeoverReason={takeover?.reason}
            onOpenApp={openApp}
            onToggleBrowser={() => void toggleBrowser()}
            onPaste={() => void paste()}
            onShowTask={canTeach ? () => void showTask() : undefined}
            onDone={takeover ? () => void done() : undefined}
        />
    )

    const saveAndLeave = async () => {
        if (await save()) close()
    }
    const steps = 'steps' in teaching ? teaching.steps : review.steps

    return (
        <TeachStage
            screen={screenView}
            recording={recording}
            notch={notch}
            aside={
                (recording || reviewing) && (
                    <TeachStepsColumn {...review} steps={steps} recording={recording} saving={saving} onSave={() => void saveAndLeave()} onAgain={() => void showTask(teaching.phase === 'review' ? (teaching.task?.slug ?? teaching.again) : undefined)} />
                )
            }
        />
    )
}

function RetryButton({ onClick, label }: { onClick: () => void; label: string }) {
    return (
        <Button size="sm" variant="outline" onClick={onClick}>
            {label}
        </Button>
    )
}
