import { createStoreConnection, type StoreListener } from './connection'
import type { StoreTransaction, Storefront, StorefrontEvents } from './types'

function fakeStore() {
    let events: StorefrontEvents | null = null
    const disconnect = jest.fn()
    const connect = jest.fn(async (handlers: StorefrontEvents) => {
        events = handlers
        return disconnect
    })
    const store = { connect } as unknown as Storefront
    return { store, disconnect, events: () => events! }
}

const listener = (ids: string[]): StoreListener & { [K in keyof StorefrontEvents]: jest.Mock } => ({
    accepts: (productId: string) => ids.includes(productId),
    onTransaction: jest.fn(),
    onPending: jest.fn(),
    onCancelled: jest.fn(),
    onError: jest.fn(),
})

const transaction = (productId: string): StoreTransaction => ({ productId, request: { store: 'apple', jws: `jws-${productId}` }, finish: async () => {} })

describe('the store connection', () => {
    it('opens once for every screen that sells, and closes with the last one', async () => {
        const { store, disconnect } = fakeStore()
        const connection = createStoreConnection(() => store)
        const leaveFirst = await connection.join(listener(['rerun.pro.monthly']))
        const leaveSecond = await connection.join(listener(['rerun.credit.1000']))
        expect(store.connect).toHaveBeenCalledTimes(1)
        leaveFirst()
        expect(disconnect).not.toHaveBeenCalled()
        leaveSecond()
        expect(disconnect).toHaveBeenCalledTimes(1)
    })

    it('hands a transaction to the screen whose sheet is open, else to the one on top that sells it', async () => {
        const { store, events } = fakeStore()
        const connection = createStoreConnection(() => store)
        const under = listener(['rerun.pro.monthly'])
        const over = listener(['rerun.pro.monthly'])
        await connection.join(under)
        await connection.join(over)

        events().onTransaction(transaction('rerun.pro.monthly'))
        expect(over.onTransaction).toHaveBeenCalledTimes(1)
        expect(under.onTransaction).not.toHaveBeenCalled()

        connection.buying(under)
        events().onTransaction(transaction('rerun.pro.monthly'))
        events().onCancelled('rerun.pro.monthly')
        expect(under.onTransaction).toHaveBeenCalledTimes(1)
        expect(under.onCancelled).toHaveBeenCalledWith('rerun.pro.monthly')
    })

    it('keeps a transaction no screen sells until one that does joins', async () => {
        const { store, events } = fakeStore()
        const connection = createStoreConnection(() => store)
        await connection.join(listener(['rerun.pro.monthly']))
        events().onTransaction(transaction('rerun.credit.1000'))
        const credit = listener(['rerun.credit.1000'])
        await connection.join(credit)
        expect(credit.onTransaction).toHaveBeenCalledWith(expect.objectContaining({ productId: 'rerun.credit.1000' }))
    })
})
