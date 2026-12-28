import { describe, expect, it } from 'vitest'

import { isAudioFileName, isVideoFileName } from './file.js'

describe('isVideoFileName', () => {
    it('knows the videos a phone plays, whatever the case of the extension', () => {
        for (const name of ['clip.mp4', 'Reel 01.MOV', 'clip.webm', 'trailer.m4v', 'old-phone.3gp']) expect(isVideoFileName(name)).toBe(true)
    })

    it('leaves out audio, documents and names without an extension', () => {
        for (const name of ['voice-over.mp3', 'brief.pdf', 'mp4', 'notes.mp4.txt']) expect(isVideoFileName(name)).toBe(false)
    })
})

describe('isAudioFileName', () => {
    it('knows audio files and leaves out videos', () => {
        expect(isAudioFileName('memo.M4A')).toBe(true)
        expect(isAudioFileName('clip.mp4')).toBe(false)
    })
})
