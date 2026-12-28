type Pausable = { pause(): void }

// One sound at a time across the app, the way the web pauses the others: an audio card, a voice message
// and a video of the viewer all claim the speaker before they play.
let playingNow: Pausable | null = null

export function claimSound(player: Pausable) {
    if (playingNow && playingNow !== player) playingNow.pause()
    playingNow = player
}

export function releaseSound(player: Pausable) {
    if (playingNow === player) playingNow = null
}
