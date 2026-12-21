import 'server-only'

import { NotificationTypeV2, type ResponseBodyV2DecodedPayload } from '@apple/app-store-server-library'
import type { AppleIapConfig } from '@/ee/lib/billing/apple/config'
import type { AppleVerifierOptions } from '@/ee/lib/billing/apple/verify'
import type { GooglePlayConfig } from '@/ee/lib/billing/google/config'
import type { DeveloperNotification } from '@/ee/lib/billing/google/push'
import { GOOGLE_ONE_TIME_PURCHASED, GOOGLE_SUBSCRIPTION_REVOKED, GOOGLE_VOIDED_ONE_TIME, GOOGLE_VOIDED_SUBSCRIPTION } from '@/ee/lib/billing/google/state'
import { isStoreOption } from '@/ee/lib/billing/store/catalog'
import { isLiveStoreEnvironment, storeGrantAllowed } from '@/ee/lib/billing/store/sandbox'
import { grantStoreCredit, revokeStoreCredit } from './credit'
import { InvalidStorePurchaseError } from './errors'
import { applyStoreOption } from './options'
import { applyStorePlan, type StoreApplyOutcome } from './plan'
import { readAppleTransaction, readGoogleProduct, readGoogleSubscription, type StoreReading } from './readings'
import { workspaceOfAccountToken } from './workspace'

export type StoreNotificationOutcome = StoreApplyOutcome | 'ignored'

const REFUNDS = new Set<string>([NotificationTypeV2.REFUND, NotificationTypeV2.REVOKE])

// A pack the store told of: granted to the workspace whose token it carries (the app reports it too,
// the grant is keyed once), or taken back after a refund.
async function applyConsumable(reading: Extract<StoreReading, { kind: 'consumable' }>, refunded: boolean): Promise<StoreNotificationOutcome> {
    if (refunded || reading.consumable.revoked) return (await revokeStoreCredit(reading.consumable)) ? 'applied' : 'unknown'
    if (reading.consumable.pending) return 'ignored'
    const workspace = await workspaceOfAccountToken(reading.consumable.accountToken)
    if (!workspace) return 'unknown'
    if ((await grantStoreCredit(workspace.id, reading.product, reading.consumable)) !== 'granted') return 'conflict'
    await reading.afterApply()
    return 'applied'
}

// A purchase nobody paid for is only applied to a workspace allowed to get one (sandbox.ts).
async function grantsWithoutPayment(reading: StoreReading): Promise<boolean> {
    const { environment, accountToken } = reading.kind === 'consumable' ? reading.consumable : (reading.state ?? { environment: 'Production', accountToken: null })
    if (isLiveStoreEnvironment(environment)) return true
    const workspace = await workspaceOfAccountToken(accountToken)
    return storeGrantAllowed(environment, workspace?.id)
}

// Every reading of a subscription is the same full state, whatever the notification that brought it.
async function applyReading(reading: StoreReading, now: Date, { refunded = false }: { refunded?: boolean } = {}): Promise<StoreNotificationOutcome> {
    if (!refunded && !(await grantsWithoutPayment(reading))) return 'ignored'
    if (reading.kind === 'consumable') return applyConsumable(reading, refunded)
    if (!reading.state) return 'ignored'
    const outcome = isStoreOption(reading.product) ? await applyStoreOption(reading.product, reading.state, now) : await applyStorePlan(reading.state, now)
    if (outcome === 'applied') await reading.afterApply()
    return outcome
}

// An App Store Server Notification V2, already verified. A consumption request asks for usage data
// Rerun does not send; TEST and the summaries of a renewal extension carry no transaction.
export async function handleAppleNotification(config: AppleIapConfig, notification: ResponseBodyV2DecodedPayload, now = new Date(), options?: AppleVerifierOptions): Promise<StoreNotificationOutcome> {
    if (notification.notificationType === NotificationTypeV2.CONSUMPTION_REQUEST) return 'ignored'
    const signedTransaction = notification.data?.signedTransactionInfo
    if (!signedTransaction) return 'ignored'
    const reading = await readAppleTransaction(config, signedTransaction, notification.data?.signedRenewalInfo ?? null, now, options)
    return applyReading(reading, now, { refunded: REFUNDS.has(notification.notificationType ?? '') })
}

// A Google Play real-time developer notification, already authenticated. It only names the purchase:
// the state is read again from the Play Developer API, then applied and acknowledged. The topic is
// shared by production and staging, so a token this hub does not hold is answered without a write.
export async function handleGooglePlayNotification(config: GooglePlayConfig, notification: DeveloperNotification, now = new Date()): Promise<StoreNotificationOutcome> {
    if (notification.packageName && notification.packageName !== config.packageName) return 'ignored'
    const { subscriptionNotification: subscription, voidedPurchaseNotification: voided, oneTimeProductNotification: oneTime } = notification

    // A voided pack names no product: the row of the grant does.
    if (voided?.productType === GOOGLE_VOIDED_ONE_TIME && voided.purchaseToken) {
        return (await revokeStoreCredit({ provider: 'google', transactionId: voided.purchaseToken })) ? 'applied' : 'unknown'
    }

    let reading: StoreReading
    try {
        if (oneTime?.purchaseToken && oneTime.sku) {
            if (oneTime.notificationType !== GOOGLE_ONE_TIME_PURCHASED) return 'ignored'
            reading = await readGoogleProduct(config, oneTime.sku, oneTime.purchaseToken)
        } else {
            const purchaseToken = subscription?.purchaseToken ?? (voided?.productType === GOOGLE_VOIDED_SUBSCRIPTION ? voided.purchaseToken : undefined)
            if (!purchaseToken) return 'ignored'
            reading = await readGoogleSubscription(config, purchaseToken, now, { revoked: subscription?.notificationType === GOOGLE_SUBSCRIPTION_REVOKED || !!voided })
        }
    } catch (err) {
        if (err instanceof InvalidStorePurchaseError) return 'unknown'
        throw err
    }
    return applyReading(reading, now)
}
