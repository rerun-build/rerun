'use client'

import { htmlAttributePreference } from '@/lib/html-attribute-preference'

import { CHAT_WIDTH_ATTRIBUTE, CHAT_WIDTH_STORAGE_KEY, CHAT_WIDTHS } from './chat-width-keys'

const chatWidth = htmlAttributePreference({ attribute: CHAT_WIDTH_ATTRIBUTE, storageKey: CHAT_WIDTH_STORAGE_KEY, values: CHAT_WIDTHS, fallback: 'default' })

export const useChatWidth = chatWidth.use

export const setChatWidth = chatWidth.set
