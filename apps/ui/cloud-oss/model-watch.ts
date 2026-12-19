// What the daily model sweep found worth telling a person (RER-1465): the models their provider
// retired, where their pins went, and a catalogue that dropped too many at once to be believed.
export type ModelRetirementReport = {
    retired: { provider: string; model: string; successor: string | null; coworkersMoved: number }[]
    outages: string[]
}

// A self-hosted install has no team board: the retirements go to the hub's log.
export async function reportModelRetirements(report: ModelRetirementReport): Promise<void> {
    for (const retired of report.retired) console.info(`[model-watch] ${retired.provider} retired ${retired.model}: pins moved to ${retired.successor ?? 'nothing (no successor)'}, ${retired.coworkersMoved} coworkers`)
    for (const provider of report.outages) console.warn(`[model-watch] the ${provider} catalogue dropped too many models at once: nothing was moved`)
}
