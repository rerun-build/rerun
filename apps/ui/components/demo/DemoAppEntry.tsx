'use client'

import dynamic from 'next/dynamic'

import { isolateDemoStorage } from '@/lib/demo/storage'

// The browser's storage is swapped before the demo's modules load: a persisted store takes hold of
// `localStorage` as it is created, and would otherwise read and write the visitor's own.
export function loadDemoApp() {
    isolateDemoStorage()
    return import('./DemoApp').then(module => module.DemoApp)
}

// In the browser only: the demo answers the page's requests itself, which it can only do once it runs.
export const DemoAppEntry = dynamic(loadDemoApp, { ssr: false })
