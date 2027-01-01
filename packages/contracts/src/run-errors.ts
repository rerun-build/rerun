// The codes the engine puts in `metadata.errorCode` of a failed run, which the hub reads to decide
// what to say and who to alert. Two processes deployed apart share them: a code is never renamed.
export const RERUN_BUDGET_ERROR_CODE = 'rerun_budget_exhausted'
// The `scope` the hub writes beside that code when the workspace's other Rerun models are paid for another way: only
// the model asked for stops. Without it, they all do.
export const RERUN_BUDGET_MODEL_SCOPE = 'model'

export const RUN_ERROR_CODES = {
    usageLimit: 'provider_usage_limit',
    modelNotInPlan: 'provider_model_not_in_plan',
    unauthorized: 'provider_unauthorized',
    authRenewed: 'provider_auth_renewed',
    overloaded: 'provider_overloaded',
    // A server error, a timeout or a connection cut: the provider failed this turn, not the request.
    unavailable: 'provider_unavailable',
    contextWindow: 'provider_context_window',
    turnFailed: 'provider_turn_failed',
    streamIncomplete: 'provider_stream_incomplete',
    refused: 'provider_refused',
    engineRestarted: 'engine_restarted',
} as const

export type RunErrorCode = (typeof RUN_ERROR_CODES)[keyof typeof RUN_ERROR_CODES] | typeof RERUN_BUDGET_ERROR_CODE
