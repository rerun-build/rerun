import { mobileApi, type HealthDataView, type SendHealthDays, type SetHealthSharing } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

export async function fetchHealthData(caller: Caller): Promise<HealthDataView> {
    return hub(mobileApi.getHealthData, caller)
}

export async function shareHealthData(caller: Caller, sharing: SetHealthSharing): Promise<HealthDataView> {
    return hub(mobileApi.shareHealthData, { ...caller, body: sharing })
}

export async function sendHealthDays(caller: Caller, sent: SendHealthDays): Promise<HealthDataView> {
    return hub(mobileApi.sendHealthDays, { ...caller, body: sent })
}

export async function stopSharingHealthData(caller: Caller): Promise<HealthDataView> {
    return hub(mobileApi.stopSharingHealthData, caller)
}
