import { isFolderRule, isInsideRemote, isSensitiveRemotePath, resolveRemotePath, type RemoteComputerView } from '@rerun/contracts'

export type FileDecision = { kind: 'allowed'; path: string; roots: string[] | null; sensitiveOk: boolean } | { kind: 'ask'; path: string; sensitive: boolean }

// A path inside one of the folders listed under "Always asks". Needs the computer's facts.
export function inAskAlwaysFolder(view: Pick<RemoteComputerView, 'settings' | 'facts'>, rawPath: string): boolean {
    const facts = view.facts!
    const path = resolveRemotePath(rawPath, facts.workDir, facts.os, facts.homeDir)
    return view.settings.askAlways.filter(isFolderRule).some(folder => isInsideRemote(path, resolveRemotePath(folder, facts.workDir, facts.os, facts.homeDir), facts.os, facts.homeDir))
}

// Where a file operation may go on a computer. Inside the working folder or a folder the owner
// always allowed, it goes; elsewhere it needs a yes, except on a computer in full access. Where
// secrets live, or in a folder under "Always asks", it always needs a yes. The computer checks the
// same on the real path, links followed.
export function fileDecision(view: Pick<RemoteComputerView, 'settings' | 'facts'>, rawPath: string, granted: string[]): FileDecision {
    const facts = view.facts!
    const path = resolveRemotePath(rawPath, facts.workDir, facts.os, facts.homeDir)
    const inside = (root: string) => isInsideRemote(path, resolveRemotePath(root, facts.workDir, facts.os, facts.homeDir), facts.os, facts.homeDir)
    const approved = granted.some(inside)
    const sensitive = isSensitiveRemotePath(path, facts.os, facts.homeDir)
    // A yes to the home folder is not a yes to the keys in it: only a yes to a path where secrets
    // live opens one.
    const secretsApproved = granted.some(root => inside(root) && isSensitiveRemotePath(resolveRemotePath(root, facts.workDir, facts.os, facts.homeDir), facts.os, facts.homeDir))
    if (sensitive && !secretsApproved) return { kind: 'ask', path, sensitive: true }
    if (!approved && inAskAlwaysFolder(view, path)) return { kind: 'ask', path, sensitive: false }
    if (view.settings.mode === 'full') return { kind: 'allowed', path, roots: null, sensitiveOk: sensitive }
    const roots = [facts.workDir, ...view.settings.allowedFolders, ...granted]
    if (!approved && !roots.some(inside)) return { kind: 'ask', path, sensitive: false }
    return { kind: 'allowed', path, roots, sensitiveOk: sensitive }
}
