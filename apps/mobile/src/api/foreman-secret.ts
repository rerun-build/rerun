import { mobileApi, type ForemanSecretAnswered } from '@rerun/contracts'

import { hub, type Caller } from '@/api/client'

// A form of the Chief of Staff, answered in its conversation: the hub reads where its request sends the
// values, the Vault included, and writes them with the caller's rights.
export async function answerForemanSecretRequest(caller: Caller, conversationId: string, values: Record<string, string>): Promise<ForemanSecretAnswered> {
    return hub(mobileApi.answerForemanSecretRequest, { ...caller, params: { id: conversationId }, body: { values } })
}
