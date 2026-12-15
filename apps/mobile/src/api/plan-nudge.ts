import { mobileApi, type PlanNudgeRecord, type PlanNudgeState } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchPlanNudge(caller: Caller): Promise<PlanNudgeState> {
    return hub(mobileApi.getPlanNudge, caller)
}

export async function recordPlanNudgeShown(caller: Caller): Promise<PlanNudgeRecord> {
    return hub(mobileApi.recordPlanNudgeShown, caller)
}
