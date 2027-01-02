import type { ComputerItem } from './types'

// Its switch is on over there, it is listening, and it is this person's to open.
export function canOpenTerminal({ canManage, status, capabilities }: Pick<ComputerItem, 'canManage' | 'status' | 'capabilities'>): boolean {
    return canManage && (status === 'online' || status === 'busy') && capabilities.includes('terminal')
}
