import { freeName } from './free-name'

describe('freeName', () => {
    it('keeps a name nothing in the folder has', () => {
        expect(freeName('IMG_1.jpg', new Set(['IMG_2.jpg']))).toBe('IMG_1.jpg')
    })

    it('numbers a photo named like another, so it never replaces it', () => {
        expect(freeName('IMG_1.jpg', new Set(['IMG_1.jpg', 'IMG_1 2.jpg']))).toBe('IMG_1 3.jpg')
    })

    it('numbers a name without an extension', () => {
        expect(freeName('.env', new Set(['.env']))).toBe('.env 2')
    })
})
