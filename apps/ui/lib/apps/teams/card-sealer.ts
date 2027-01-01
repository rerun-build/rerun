import { createSealer } from '@/lib/crypto/seal'
import type { CardSealer } from './cards'

// Teams hands a button back as the person's client sent it: sealed, it can only be one the hub drew.
export const teamsCardSealer: CardSealer = createSealer({ info: 'rerun teams cards', keyEnv: 'TWO_STEP_SEAL_KEY' })
