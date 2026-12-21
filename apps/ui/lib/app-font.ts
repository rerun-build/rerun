'use client'

import { APP_FONT_ATTRIBUTE, APP_FONT_STORAGE_KEY, APP_FONTS } from '@/lib/app-font-keys'
import { htmlAttributePreference } from '@/lib/html-attribute-preference'

const appFont = htmlAttributePreference({ attribute: APP_FONT_ATTRIBUTE, storageKey: APP_FONT_STORAGE_KEY, values: APP_FONTS, fallback: 'default' })

export const useAppFont = appFont.use

export const setAppFont = appFont.set
