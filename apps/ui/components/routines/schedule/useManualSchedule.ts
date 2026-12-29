import { changeSchedule, localIsoDate, nextRunOf, onceFrom, readTiming, writeTiming, type ManualSchedule, type RoutineTiming } from '@rerun/contracts'
import { useMemo, useState } from 'react'

export type SchedulePickerProps = {
    timing: RoutineTiming
    // The routine as it is saved: a cadence in weeks keeps its first week.
    saved?: RoutineTiming | null
    timezone: string
    now: Date
    disabled?: boolean
    onChange: (timing: RoutineTiming) => void
    // Reads a schedule said in words; the error to show when it understands none.
    onDescribe: (text: string) => Promise<{ timing: RoutineTiming } | { error: string }>
}

const keyOf = (timing: RoutineTiming) => JSON.stringify(timing.mode === 'cron' ? [timing.cron, timing.everyWeeks, timing.weeksFrom ?? null] : [timing.runAtLocal])

export function useManualSchedule({ timing, saved, timezone, now, onChange }: SchedulePickerProps) {
    const [draft, setDraft] = useState(() => ({ key: keyOf(timing), manual: readTiming(timing) }))
    // A timing that did not come from these controls (read from a sentence, another routine) is read again;
    // their own stays as picked, so ticking the seventh day does not turn the week into "every day".
    const manual = draft.key === keyOf(timing) ? draft.manual : readTiming(timing)

    const write = (next: ManualSchedule) => {
        const written = writeTiming(next)
        setDraft({ key: keyOf(written), manual: next })
        onChange(written)
    }
    const patch = (change: Partial<ManualSchedule>) => write(changeSchedule(manual, change))
    const run = useMemo(() => nextRunOf(timing, timezone, now, saved?.mode === 'cron' ? saved : null), [timing, timezone, now, saved])
    const setOnce = () => {
        if (manual.kind !== 'once') write(onceFrom(manual, timezone, now, run))
    }

    // A cron with no zone runs in the machine's, which the browser does not know: no next run to show
    // rather than a wrong one. Nor for a cron that never runs.
    const nextRun = timing.mode === 'cron' && (!timezone || !run) ? undefined : run
    return { manual, patch, setOnce, today: localIsoDate(now, timezone || null), nextRun }
}
