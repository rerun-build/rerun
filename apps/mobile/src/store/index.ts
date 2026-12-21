import * as Application from 'expo-application'
import { Platform } from 'react-native'

import { environment } from '@/config/environment'
import { currentLocale } from '@/i18n/translator'

import { createStoreConnection } from './connection'
import { mockStorefront, type MockOutcome } from './mock-storefront'
import type { Storefront } from './types'

export type { StoreListener } from './connection'
export type { Storefront } from './types'

const MOCK_OUTCOMES: readonly MockOutcome[] = ['buy', 'fail', 'cancel']

// A development build of the app is `build.rerun.app.dev` on some phones; the local hub checks the
// transactions against the store build's bundle.
const storeBundleId = () => (Application.applicationId ?? 'build.rerun.app').replace(/\.dev$/, '')

function mock(): Storefront {
    const outcome = MOCK_OUTCOMES.find(value => value === process.env.EXPO_PUBLIC_STORE_OUTCOME) ?? 'buy'
    return mockStorefront({ bundleId: storeBundleId(), storefront: process.env.EXPO_PUBLIC_STOREFRONT?.toUpperCase() || 'FRA', outcome, language: currentLocale })
}

// `EXPO_PUBLIC_STORE=mock` swaps the store for one that sells without a store, against a local hub
// only: a store build is bound to production or staging and never takes it. The native store is
// loaded on first use: a build made before the store's module was added has no native side for it,
// and importing it there would throw at launch.
let chosen: Storefront | null = null

// A build without the store's native module sells nothing: no product, no storefront.
const noStore: Storefront = {
    provider: Platform.OS === 'android' ? 'google' : 'apple',
    connect: async () => () => {},
    products: async () => ({}),
    storefront: async () => null,
    buy: async () => {
        throw new Error('This build has no store.')
    },
    restore: async () => [],
    manage: async () => {},
}

function native(): Storefront {
    try {
        return (require('./native-storefront') as typeof import('./native-storefront')).nativeStorefront
    } catch (error) {
        console.warn('[store] this build has no store module', error)
        return noStore
    }
}

export function storefront(): Storefront {
    chosen ??= process.env.EXPO_PUBLIC_STORE === 'mock' && environment.name === 'local' ? mock() : native()
    return chosen
}

// The storefront is read once per launch: a store account changes country rarely, and every billing
// call carries it.
let storefrontCode: Promise<string | null> | null = null

export function storefrontCountry(): Promise<string | null> {
    storefrontCode ??= storefront()
        .storefront()
        .catch(() => null)
    return storefrontCode
}

export const storeConnection = createStoreConnection(storefront)
