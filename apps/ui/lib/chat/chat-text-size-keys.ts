// Kept out of a 'use client' module: ChatTextSizeBootstrap, a server component, writes them into its
// inline script, and a client module would hand it `undefined` instead.
export const CHAT_TEXT_SIZE_ATTRIBUTE = 'data-chat-text-size'

export const CHAT_TEXT_SIZE_STORAGE_KEY = 'rerun.chat-text-size'

export const CHAT_TEXT_SIZES = ['small', 'default', 'large'] as const

export type ChatTextSize = (typeof CHAT_TEXT_SIZES)[number]
