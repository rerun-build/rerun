import { customAlphabet } from 'nanoid'

const alphabet = '0123456789abcdefghijklmnopqrstuvwxyz'

export const newId = customAlphabet(alphabet, 21)

export const nowIso = () => new Date().toISOString()
