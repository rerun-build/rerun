'use client'

import dynamic from 'next/dynamic'

// The Brain's editor (tiptap) and every page of the Settings (charts, passkeys, billing) are most of
// the menu's weight: they load when they first open, or when the browser has nothing else to do.
export const loadKnowledgeBaseDialog = () => import('@/components/dialogs/KnowledgeBaseDialog').then(module => module.KnowledgeBaseDialog)
export const loadSettingsDialogHost = () => import('@/components/settings/SettingsDialogHost').then(module => module.SettingsDialogHost)

export const LazyKnowledgeBaseDialog = dynamic(loadKnowledgeBaseDialog, { ssr: false })
export const LazySettingsDialogHost = dynamic(loadSettingsDialogHost, { ssr: false })
