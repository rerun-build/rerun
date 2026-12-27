// Where the person is on the car's screen, at most 3 templates deep: the call the app opens on (`root`), the
// list of coworkers over it, the call of another coworker over the list.
export type CarFlow = { root: string; listOpen: boolean; pushed: string | null; ended: boolean }

export type CarEvent = { type: 'coworkers' } | { type: 'end' } | { type: 'pick'; id: string } | { type: 'popped'; depth: number }

export function carFlowOn(root: string): CarFlow {
    return { root, listOpen: false, pushed: null, ended: false }
}

export function carFlowAfter(flow: CarFlow, event: CarEvent): CarFlow {
    switch (event.type) {
        // Hung up: the list stays, to call someone else, or the same one again. Opening the list hangs up
        // too: CarPlay leaves the microphone on only under the call's own screen.
        case 'coworkers':
        case 'end':
            return { ...flow, listOpen: true, pushed: null, ended: true }
        case 'pick':
            return event.id === flow.root ? carFlowOn(flow.root) : { ...flow, listOpen: true, pushed: event.id, ended: false }
        // Back on the call the app opens on: it rings again, as when the app opened.
        case 'popped':
            return event.depth <= 1 ? carFlowOn(flow.root) : { ...flow, listOpen: true, pushed: null, ended: true }
    }
}

// The coworker the car is on the phone with, null once hung up.
export function carCallee(flow: CarFlow): string | null {
    return flow.ended ? null : (flow.pushed ?? flow.root)
}
