import { changingFields, type TaughtValues, type TaughtVersion } from '@rerun/contracts'

// The ids of the steps whose value is different each time the task runs.
export type ChangingSteps = ReadonlySet<string>

export function toggled(changing: ChangingSteps, id: string): ChangingSteps {
    const next = new Set(changing)
    if (!next.delete(id)) next.add(id)
    return next
}

// A value for every field that changes: the one given, else the one it was shown with.
export const valuesFor = (version: TaughtVersion, given: TaughtValues = {}): TaughtValues => Object.fromEntries(changingFields(version).map(({ field, value }) => [field, given[field] ?? value]))
