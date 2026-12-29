import type { AgentCapturePlan, CaptureSelection, CaptureSourceSpace } from '@/lib/templates/capture'

type CaptureSourcesResult = { ok: true; spaces: CaptureSourceSpace[] } | { ok: false; error: string }
type CapturePlanResult = { ok: true; plans: AgentCapturePlan[] } | { ok: false; error: string }
type CaptureRunResult = { ok: true; captured: number; warnings: string[] } | { ok: false; error: string }

// One action per prop, each answering a discriminated result instead of throwing: the same flow is
// mounted by the admin console and by an organization's console, which authorize the caller in
// completely different ways and address the template by slug on one side, by id on the other.
// `chiefOfStaff`: an organization's template also carries install instructions for the Chief of Staff of
// the workspaces it goes to, and starts from these (null for none). The other shells leave it out, and
// their capture never receives `chiefOfStaffInstall`.
export type CaptureActions = {
    listSources: () => Promise<CaptureSourcesResult>
    plan: (input: { spaceId: string; agentIds: string[] }) => Promise<CapturePlanResult>
    capture: (input: { spaceId: string; selections: CaptureSelection[]; chiefOfStaffInstall?: string | null }) => Promise<CaptureRunResult>
    chiefOfStaff?: { install: string | null }
}
