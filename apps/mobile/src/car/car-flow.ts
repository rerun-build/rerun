// Where the person is on the car's screen, at most 3 templates deep: the coworkers, the conversations of
// the one opened, the call in one of them.
export type CarFlow = { coworkerId: string | null; calling: boolean }

export type CarEvent = { type: 'open'; coworkerId: string } | { type: 'call' } | { type: 'end' } | { type: 'popped'; depth: number }

// `onThePhone`: who the phone was already on the phone with when the car connected. That call goes on.
export function carFlowOn(onThePhone: string | null): CarFlow {
    return { coworkerId: onThePhone, calling: onThePhone !== null }
}

export function carFlowAfter(flow: CarFlow, event: CarEvent): CarFlow {
    switch (event.type) {
        case 'open':
            return { coworkerId: event.coworkerId, calling: false }
        case 'call':
            return { ...flow, calling: flow.coworkerId !== null }
        case 'end':
            return { ...flow, calling: false }
        case 'popped':
            return { coworkerId: event.depth <= 1 ? null : flow.coworkerId, calling: false }
    }
}
