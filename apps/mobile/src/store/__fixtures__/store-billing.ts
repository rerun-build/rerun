import { STORE_PRODUCTS, type StoreBilling } from '@rerun/contracts'

import type { StoreItem } from '../types'

export const ACCOUNT_TOKEN = '7d7c1c5e-8b8b-4b5e-9d47-0f9a4b0c2a11'

// What the hub answers an admin of a new workspace on a store that sells: the trial, every product.
export const SELLING: StoreBilling = {
    provider: 'apple',
    sold: true,
    accountToken: ACCOUNT_TOKEN,
    productIds: STORE_PRODUCTS.map(product => product.id),
    plan: { offer: 'trial', reason: null, billedBy: null, status: null, interval: null, trialEndsAt: null, renewsAt: null, cancelAt: null },
    credits: 1250,
    options: { machine: 'small', storagePacks: 0, linkedinSlots: 0, whatsappSlots: 1, slackSlots: 0, telegramSlots: 0, storeProducts: [] },
    webCheckout: false,
}

export const NOT_SOLD: StoreBilling = { ...SELLING, sold: false, accountToken: null, productIds: [], plan: { ...SELLING.plan, offer: 'none', reason: 'not_sold' } }

const item = (productId: string, displayPrice: string, amount: number, trialDays: number | null = null): StoreItem => ({ productId, displayPrice, amount, currency: 'USD', trialDays, offerToken: null })

// The store's prices, as an American account sees them.
export const ITEMS: Record<string, StoreItem> = {
    'rerun.pro.monthly': item('rerun.pro.monthly', '$29.99', 29.99, 3),
    'rerun.pro.monthly.paid': item('rerun.pro.monthly.paid', '$31.99', 31.99),
    'rerun.pro.yearly': item('rerun.pro.yearly', '$289.99', 289.99),
    'rerun.credit.1000': item('rerun.credit.1000', '$11.99', 11.99),
    'rerun.credit.2000': item('rerun.credit.2000', '$23.99', 23.99),
    'rerun.machine.medium': item('rerun.machine.medium', '$22.99', 22.99),
    'rerun.machine.large': item('rerun.machine.large', '$79.99', 79.99),
    'rerun.storage.1': item('rerun.storage.1', '$11.99', 11.99),
    'rerun.storage.2': item('rerun.storage.2', '$23.98', 23.98),
}
