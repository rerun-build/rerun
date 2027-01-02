'use client'

import { storedSwitch } from '@/lib/stored-preference'

// Whether the message box shows how full the conversation's context is. Off unless switched on in
// Display, kept on this device. The ring of the subscription's usage around the model stays either way.
export const { read: readContextGauge, set: setContextGauge, useValue: useContextGauge } = storedSwitch('rerun:context-gauge', false)
