import type { StoreTransaction, Storefront, StorefrontEvents } from './types'

// One screen that sells: the products it takes the transactions of, and what to do with them.
export type StoreListener = StorefrontEvents & { accepts: (productId: string) => boolean }

// The store keeps one connection for the whole app, however many screens sell at once (the plan-less
// screen under the paywall, a purchase sheet over a conversation): a screen that goes away must not
// close it under the others. A transaction goes to the screen that asked for it, else to the
// screen on top that sells its product; a transaction no screen takes waits for one that does, since
// it stays unfinished in the store until the hub has it.
export function createStoreConnection(store: () => Storefront) {
    const listeners: StoreListener[] = []
    const waiting: StoreTransaction[] = []
    let buyer: StoreListener | null = null
    let opening: Promise<void> | null = null
    let close: (() => void) | null = null

    const owner = (productId: string | null): StoreListener | null => {
        if (buyer && listeners.includes(buyer) && (productId === null || buyer.accepts(productId))) return buyer
        if (productId === null) return null
        for (let index = listeners.length - 1; index >= 0; index -= 1) if (listeners[index].accepts(productId)) return listeners[index]
        return null
    }

    const events: StorefrontEvents = {
        onTransaction: transaction => {
            const listener = owner(transaction.productId)
            if (listener) listener.onTransaction(transaction)
            else waiting.push(transaction)
        },
        onPending: productId => owner(productId)?.onPending(productId),
        onCancelled: productId => owner(productId)?.onCancelled(productId),
        onError: (message, productId) => owner(productId)?.onError(message, productId),
    }

    const deliverWaiting = (listener: StoreListener) => {
        for (const transaction of [...waiting]) {
            if (!listener.accepts(transaction.productId)) continue
            waiting.splice(waiting.indexOf(transaction), 1)
            listener.onTransaction(transaction)
        }
    }

    return {
        // Resolves once the store answers; the function it gives leaves the connection.
        async join(listener: StoreListener): Promise<() => void> {
            listeners.push(listener)
            opening ??= store()
                .connect(events)
                .then(disconnect => {
                    if (listeners.length === 0) disconnect()
                    else close = disconnect
                })
                .catch(error => {
                    opening = null
                    throw error
                })
            try {
                await opening
            } catch (error) {
                listeners.splice(listeners.indexOf(listener), 1)
                throw error
            }
            deliverWaiting(listener)
            return () => {
                const index = listeners.indexOf(listener)
                if (index >= 0) listeners.splice(index, 1)
                if (buyer === listener) buyer = null
                if (listeners.length > 0) return
                close?.()
                close = null
                opening = null
            }
        },
        // The screen whose purchase sheet is open hears its outcome, whichever screen is on top.
        buying(listener: StoreListener) {
            buyer = listener
        },
    }
}
