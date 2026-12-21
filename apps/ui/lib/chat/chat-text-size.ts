'use client'

import { htmlAttributePreference } from '@/lib/html-attribute-preference'

import { CHAT_TEXT_SIZE_ATTRIBUTE, CHAT_TEXT_SIZE_STORAGE_KEY, CHAT_TEXT_SIZES } from './chat-text-size-keys'

const chatTextSize = htmlAttributePreference({ attribute: CHAT_TEXT_SIZE_ATTRIBUTE, storageKey: CHAT_TEXT_SIZE_STORAGE_KEY, values: CHAT_TEXT_SIZES, fallback: 'default' })

export const useChatTextSize = chatTextSize.use

export const setChatTextSize = chatTextSize.set
