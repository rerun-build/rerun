export type RewindCoworker = {
    id: string
    name: string
    runs: number
    hours: number
}

export type RewindApp = {
    slug: string
    name: string
    // A path under /services or a full URL, as the services catalog stores it.
    logo: string
    calls: number
}

export const REWIND_PERSONAS = ['night-shift', 'lead-machine', 'conductor', 'researcher'] as const
export type RewindPersona = (typeof REWIND_PERSONAS)[number]

export type RewindYear = {
    year: number
    workspaceName: string
    // Set when the workspace was created during the year: its Rewind counts its first days.
    startedOn: string | null
    hoursWorked: number
    runs: number
    // Sorted by runs, the first one is the coworker of the year.
    coworkers: RewindCoworker[]
    // Runs started in each hour of the day, 0 to 23, in the workspace's time zone.
    hourly: number[]
    busiestDay: { date: string; runs: number }
    longestRun: { title: string; coworker: string; minutes: number }
    // Sorted by calls.
    apps: RewindApp[]
    pagesRead: number
    wordsWritten: number
    filesWritten: number
    // Kept out of the share card: its text belongs to the workspace.
    memory: { content: string; recalls: number; coworker: string } | null
    persona: RewindPersona
    // Share of Rerun workspaces that did more runs, in percent. Null below a meaningful sample.
    topPercent: number | null
}

export const NIGHT_HOURS = [23, 0, 1, 2, 3, 4, 5, 6]
