// What a sign-in changes to the name of a Vault entry (RER-1666). `reported` is who the new account
// says it is, `former` what the account it replaces had said, both best effort.
type NamedEntry = { name: string; label?: string; customLabel?: string }

export type SignInNames = { label?: string | null; customLabel?: null }

// The label an entry got from the account a sign-in just replaced. With no name read for the new one,
// it would name an account the entry no longer acts with.
export function formerLabelIsStale(label: string | undefined, former: string | undefined, reported: string | undefined): boolean {
    return !reported && label !== undefined && label === former
}

// A name given on the naming page that only repeats who the former account said it was: it goes with
// that account, whether the new one can say who it is or not.
function copiedName(entry: NamedEntry, former: string | undefined): boolean {
    const custom = entry.customLabel?.trim()
    return !!custom && (custom === former || custom === entry.label)
}

// The app's own name, numbered or not ("Instagram 2"): it tells nothing of the account, and gives way to
// the name a sign-in reports.
function numberedAppName(entry: NamedEntry): boolean {
    const custom = entry.customLabel?.trim()
    if (!custom || !custom.toLowerCase().startsWith(entry.name.toLowerCase())) return false
    return /^(?: \d+)?$/.test(custom.slice(entry.name.length))
}

// A name the person typed stays.
export function signInAccountNames(entry: NamedEntry, reported: string | undefined, former: string | undefined): SignInNames {
    const label = reported ?? (formerLabelIsStale(entry.label, former, reported) ? null : undefined)
    const dropsCustom = copiedName(entry, former) || (!!reported && numberedAppName(entry))
    return { ...(label === undefined ? {} : { label }), ...(dropsCustom ? { customLabel: null } : {}) }
}
