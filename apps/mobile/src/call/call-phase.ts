// `ringing` lasts from the tap on the call button to the first word of the coworker picking up.
// Kept free of React Native: the car's screens, which the admin's lab draws too, read it.
export type CallPhase = 'ringing' | 'listening' | 'thinking' | 'speaking' | 'blocked'
