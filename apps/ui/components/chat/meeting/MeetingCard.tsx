'use client'

import { isMeetingOngoing, isMeetingPlanned, isMeetingSettled, meetingOfStarted, type Meeting, type StartedMeeting } from '@rerun/contracts'
import { Appear } from '@rerun/ui/motion'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { leaveMeetingAction, meetingAction, retryMeetingAction } from '@/app/api/_actions/meetings.actions'
import { MeetingBlock } from '@/components/chat/meeting/MeetingBlock'
import { setMeetingDocked, useMeetingDocked } from '@/components/chat/meeting/meeting-dock'
import { useErrorText } from '@/hooks/useErrorText'
import { useVisibleInterval } from '@/hooks/useVisibleInterval'

const POLL_MS = 5_000
const PLANNED_POLL_MS = 60_000

// A coworker's video call, in the chat where it was sent into it: read again every few seconds while
// the call goes on, then once more for the summary it writes after. While the conversation's latest
// call is live, the copy `docked` on the composer shows it and the one in the transcript steps aside.
export function MeetingCard({ started, docked = false }: { started: StartedMeeting; docked?: boolean }) {
    const errorText = useErrorText()
    const [meeting, setMeeting] = useState<Meeting | null>(null)
    const [gone, setGone] = useState(false)
    const [acting, setActing] = useState(false)

    const read = useCallback(async () => {
        const res = await meetingAction(started.agentId, started.meetingId).catch(() => null)
        if (!res?.ok) return
        if ('gone' in res) return setGone(true)
        setMeeting(res.meeting)
    }, [started.agentId, started.meetingId])

    const handedToDock = useMeetingDocked(started.meetingId) && !docked
    // Once over, the summary comes a minute or two later: the card keeps reading until it is there.
    const settled = gone || (meeting !== null && isMeetingSettled(meeting))
    const poll = useCallback(() => (settled || handedToDock ? undefined : read()), [read, settled, handedToDock])
    const shown = meeting ?? meetingOfStarted(started)
    useVisibleInterval(poll, isMeetingPlanned(started, shown) ? PLANNED_POLL_MS : POLL_MS)

    // Live only once read: a call reopened after it ended never flashes on the composer.
    const live = meeting !== null && !gone && isMeetingOngoing(meeting.state)
    useEffect(() => {
        if (!docked) return
        setMeetingDocked(started.meetingId, live)
        return () => setMeetingDocked(started.meetingId, false)
    }, [docked, live, started.meetingId])

    const act = async (action: typeof leaveMeetingAction) => {
        setActing(true)
        const res = await action(started.agentId, started.meetingId)
        setActing(false)
        if (!res.ok) return toast.error(errorText(res))
        if ('meeting' in res) setMeeting(res.meeting)
    }

    const block = <MeetingBlock meeting={shown} busy={acting} docked={docked} onOpen={() => window.open(shown.url, '_blank', 'noopener,noreferrer')} onLeave={() => void act(leaveMeetingAction)} onRetry={() => void act(retryMeetingAction)} />
    if (docked) {
        return (
            <Appear preset="collapse" show={live}>
                <div className="pb-2">{block}</div>
            </Appear>
        )
    }
    return handedToDock ? null : block
}
