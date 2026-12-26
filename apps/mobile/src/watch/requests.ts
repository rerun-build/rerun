import { answerFromWatch } from './answer-from-watch'
import { askChiefFromWatch } from './chief-from-watch'
import { addWatchRequestListener, respondToWatch } from './watch-link'

// Imported by the root layout, so it listens from the top of every launch, the background ones the watch
// wakes the phone for included.
addWatchRequestListener(request => {
    if (request.kind === 'answer') void answerFromWatch(request).then(respondToWatch)
    else void askChiefFromWatch(request).then(respondToWatch)
})
