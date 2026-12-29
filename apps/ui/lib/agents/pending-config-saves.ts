const pendingSaves = new Map<string, Promise<unknown>>()

// The panel sends some of a coworker's settings as it closes: opened again before that write lands, it
// would read the values from before it, and could save them back.
export const configSaved = (agentId: string): Promise<unknown> => pendingSaves.get(agentId) ?? Promise.resolve()

export function trackConfigSave<T>(agentId: string, save: Promise<T>): Promise<T> {
    const landed = Promise.allSettled([pendingSaves.get(agentId), save]).then(() => {
        if (pendingSaves.get(agentId) === landed) pendingSaves.delete(agentId)
    })
    pendingSaves.set(agentId, landed)
    return save
}
