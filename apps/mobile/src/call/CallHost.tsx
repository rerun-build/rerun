import { useEffect, useLayoutEffect } from 'react'

import { hangUpCall, publishCall, unpublishCall, useCalls } from './active-call'
import { onHangUpRequest } from './call-control'
import { useCall } from './useCall'

function OngoingCall({ id, agentId, name }: { id: number; agentId: string; name: string }) {
    const { session, waitingOnPhone } = useCall(agentId, name)
    // Before paint: the screen that placed the call draws it on its next frame.
    useLayoutEffect(() => {
        publishCall({ id, session, waitingOnPhone })
    }, [id, session, waitingOnPhone])
    useLayoutEffect(() => () => unpublishCall(id), [id])
    // The End button of the lock screen and of the Android notification.
    useEffect(() => onHangUpRequest(hangUpCall), [])
    return null
}

// The call of the phone, run here rather than by a screen: the car's screen starts one with the phone
// locked, and it goes on while either screen still shows it.
export function CallHost() {
    const { placed } = useCalls()
    useLayoutEffect(() => () => hangUpCall(), [])
    return placed ? <OngoingCall key={placed.id} id={placed.id} agentId={placed.agentId} name={placed.name} /> : null
}
