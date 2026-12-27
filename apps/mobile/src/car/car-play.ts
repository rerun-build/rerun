import { requireOptionalNativeModule, type NativeModule } from 'expo'
import { Platform } from 'react-native'

import type { CarBarButton, CarScreen, CarVoiceState } from './car-screens'

// One template of CarPlay's stack, bottom first. `key` names it across updates: the native side keeps a
// template whose key stays, and only changes what it shows.
export type CarEntry = { key: string; screen: Extract<CarScreen, { kind: 'list' | 'voice' }> }
export type CarAlert = Extract<CarScreen, { kind: 'alert' }>

type CarPlayEvents = {
    connected: () => void
    disconnected: () => void
    button: (event: { id: CarBarButton['id'] }) => void
    pick: (event: { id: string }) => void
    // The person went back with CarPlay's own button: what is left of the stack.
    popped: (event: { depth: number }) => void
    alertDone: () => void
    // Another app of the car came to the front.
    background: () => void
}

declare class CarPlayModule extends NativeModule<CarPlayEvents> {
    isConnected(): boolean
    // `states`: every state of a call, which a voice template is made with once.
    setStack(entries: CarEntry[], states: CarVoiceState[]): void
    showAlert(alert: CarAlert | null): void
    // Draws the view as the picture of this coworker's call, kept until the car leaves.
    setFace(agentId: string, viewTag: number): Promise<boolean>
}

// Only in an iPhone binary built with it (modules/car-play): null on Android and in an older build.
export const CarPlay = Platform.OS === 'ios' ? requireOptionalNativeModule<CarPlayModule>('CarPlay') : null
