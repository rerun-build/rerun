'use client'

import { createContext, useContext } from 'react'

import type { ReadChatFile } from '@/components/chat/AttachmentLightbox'

export type WindowedFile = {
    path: string
    name: string
    // Where its bytes come from, which also tells two files of the same path apart.
    rawUrl: string
    read: ReadChatFile
}

// `from`: what was clicked, so the window finds the chat it must leave readable.
export type OpenFileRequest = { file: WindowedFile; from: HTMLElement | null }

export const FileWindowContext = createContext<((request: OpenFileRequest) => void) | null>(null)

// Null where no window can open: the file then takes the screen.
export function useOpenFileWindow() {
    return useContext(FileWindowContext)
}
