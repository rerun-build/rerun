'use client'

import { storedSwitch } from '@/lib/stored-preference'

// Whether a coworker's answer is drawn in bubbles, one per section. On unless switched off in Display,
// kept on this device: the answer is then written whole on the page.
export const { set: setAnswerBubbles, useValue: useAnswerBubbles } = storedSwitch('rerun:answer-bubbles', true)
