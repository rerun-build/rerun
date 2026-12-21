// A transaction the hub cannot read: forged, for another app, or one the store does not know.
export class InvalidStorePurchaseError extends Error {}

// A product this hub does not sell: answered `unknown_product` to the app, acknowledged to the store.
export class UnknownStoreProductError extends InvalidStorePurchaseError {}

// The unique index on store_subscription_id refused the write: another workspace took the
// subscription between the read and the write.
export class StoreSubscriptionTakenError extends Error {}
