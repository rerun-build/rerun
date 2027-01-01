import { RERUN_BUDGET_ERROR_CODE, RERUN_CONNECTION_ID, RUN_ERROR_CODES, describeSubscriptionLimit, type Provider, type RunErrorCode } from '@rerun/contracts'
import { repairBoxDefault } from '../../agents/availability.js'
import { providerRuntime } from '../../agents/provider-registry.js'
import { recordRefusedModel } from '../../connections/cli-models.js'
import { recordCredentialRejected } from '../../connections/credential-rejections.js'
import { armCreditLatch, armPlanLimitLatch } from '../../connections/plan-limits.js'
import type { LoadedConnection } from '../../connections/types.js'
import { logger } from '../../lib/logger.js'
import { armBudgetLatch, budgetLatchTarget } from '../budget-latch.js'
import { chatGptWorkspaceError, ClaudeSignInRenewedError, errorMessageOf, isClaudePlanEnded, isFetchTimeout, isSuspendedAccount, openAiCreditsError, paymentRequired, ProviderRefusedError, refusalReason, unreachableEndpointError } from '../provider-errors.js'
import { DISK_FULL_MESSAGE, isDiskFullError } from '../resources/disk.js'
import { diskIsShortNow, MACHINE_BUSY_MESSAGE, machineIsBusy } from '../resources/monitor.js'

type RunFailure = { error: unknown; errorCode?: RunErrorCode | null }

// What the attempt ran on when it failed.
type FailedOn = { provider: Provider; connection: LoadedConnection | null; model: string }

// `outOfCredits`: what ran out does not come back with the plan's window (credits, a spend cap, an
// account with no plan at all), so the run is not paused for it.
type ExplainedRunError = { error: unknown; errorCode: RunErrorCode | null; outOfCredits: boolean }

// The error a failed run is stored and shown under: the provider's own words, unless the engine knows
// better what the person can do about it. Reads the state of the machine, writes nothing.
export function explainRunError(failure: RunFailure, { provider, connection }: Omit<FailedOn, 'model'>, spawnToken: string | undefined): ExplainedRunError {
    const runtime = providerRuntime(provider)
    let { error, errorCode } = failure
    if (errorCode === RUN_ERROR_CODES.unauthorized && runtime.signInOutlived?.(connection, spawnToken)) {
        error = new ClaudeSignInRenewedError()
        errorCode = RUN_ERROR_CODES.authRenewed
    }
    if (errorCode === RUN_ERROR_CODES.refused) error = new ProviderRefusedError(refusalReason(error))
    const unreachable = runtime.ownEndpoint ? unreachableEndpointError(connection?.config.baseUrl, error) : null
    if (unreachable) error = unreachable
    const outOfCredits = errorCode === RUN_ERROR_CODES.usageLimit ? (openAiCreditsError(provider, error) ?? chatGptWorkspaceError(provider, error)) : null
    if (outOfCredits) error = outOfCredits
    const limit = errorCode === RUN_ERROR_CODES.usageLimit ? describeSubscriptionLimit(errorMessageOf(error)) : null
    // An Anthropic key at its spend limit gets its access back on the first of the month, or when its owner raises the limit.
    const stopsForGood = limit?.scope === 'no_subscription' || (limit?.plan === 'anthropic' && limit.scope === 'spend')
    const outOfPaidCredit = errorCode === RUN_ERROR_CODES.usageLimit && paymentRequired(provider, failure.error)
    // A run whose writes failed for want of space says so instead of SQLITE_FULL.
    if (isDiskFullError(error) && diskIsShortNow()) error = new Error(DISK_FULL_MESSAGE)
    // A model that timed out on a loaded machine: the machine made the engine late, not the provider,
    // and a backup on the same machine would be late too.
    if (isFetchTimeout(error) && machineIsBusy()) {
        error = new Error(MACHINE_BUSY_MESSAGE)
        errorCode = null
    }
    return { error, errorCode: errorCode ?? null, outOfCredits: outOfCredits !== null || stopsForGood || outOfPaidCredit }
}

// What a failure says about the connection the run billed, kept for the runs that follow.
export async function applyRunErrorEffects(errorCode: RunErrorCode | null, { provider, connection, model }: FailedOn, error: unknown): Promise<void> {
    if (errorCode === RERUN_BUDGET_ERROR_CODE) armBudgetLatch(budgetLatchTarget(error, model))
    if (errorCode === RUN_ERROR_CODES.usageLimit && connection && connection.id !== RERUN_CONNECTION_ID) {
        if (paymentRequired(provider, error)) armCreditLatch(connection.id, model)
        else armPlanLimitLatch(connection.id, Date.now(), model)
    }
    // The token is still on file, so the connection would keep reading "Ready" while every
    // run on it fails. The keyless Rerun connection answers for the hub's key, not the user's.
    if (errorCode === RUN_ERROR_CODES.unauthorized && connection && connection.id !== RERUN_CONNECTION_ID) recordCredentialRejected(connection.id, Date.now(), { suspended: isSuspendedAccount(error), planEnded: isClaudePlanEnded(error) })
    // Codex's and Grok's answer to a real request outranks the list they gave: the model is
    // greyed out from now on, and a box default naming it moves to one the account serves.
    if (errorCode === RUN_ERROR_CODES.modelNotInPlan && providerRuntime(provider).refusesUnlistedModels && connection) {
        recordRefusedModel(connection.id, model)
        await repairBoxDefault(connection).catch(err => logger.warn({ err, connection: connection.id }, 'box default repair failed'))
    }
}
