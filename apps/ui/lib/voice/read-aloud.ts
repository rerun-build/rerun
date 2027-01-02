'use client'

import { storedSwitch } from '@/lib/stored-preference'

// Whether each new reply of a coworker is read aloud as it arrives. Off unless switched on in
// Display, kept on this device.
export const { set: setReadAloud, useValue: useReadAloud } = storedSwitch('rerun:read-aloud', false)
