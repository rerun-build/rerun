// A string names the product with `{brand}`, which the pack fills in when it loads: an organization
// shows the app under its own name, on the web, the desktop app and the mobile app alike. These say
// "Rerun" itself: Rerun's site, the screens of the apps before anyone is signed in (a server picked,
// nobody's brand known yet), what an organization's workspace never shows (the Chief of Staff, requests
// and reports to the Rerun team), and the keys about the company behind the product.
const RERUN_NAMESPACES = /^landing[A-Z]|^mobileAuth$/

export const RERUN_KEYS = [
    /^desktopApp\.server\./,
    /^desktopShell\.server\.otherServer$/,
    /^mobileChat\.(empty\.team|foreman)\./,
    /^mobileChat\.feedback\.disclaimer$/,
    /^mobileHitl\.(pending\.feature|receipts\.featureSent)$/,
    /^mobileHome\.account\.leaveServerMessage$/,
    /^billing\.lifetime\.title$/,
    /^billing\.checkout\.pay\.authorize$/,
    /^billing\.checkout\.card\.payLaterFootnote$/,
    /^billing\.parts\.terms$/,
    /^emails\.(subjects\.)?(creatorPitch|lifetimeCode)\b/,
    /^errors\.(machineBelongsToCloud|serversManagedByCloud)$/,
    /^kit\.experts\./,
    // The agency's console names Rerun's own templates, next to the agency's: its brand would say the opposite.
    /^organization\.access\.(features|effects)\.rerunTemplates\./,
    /^organization\.templates\.(first\.steps\.hireHow|library\.(browse|title)|detail\.library)$/,
    /^organization\.client\.people\.rerunRoles$/,
    // The setup of the agency's own apps: the steps Rerun's team does, beside the agency's own turn.
    /^organization\.apps\.(owner\.us|offer\.info|road\.(line|accounts\.line|build\.title))$/,
    // The agency's profile on the Experts page of Rerun's own site, where Rerun's users look for help.
    /^organization\.expert\./,
    /^organization\.newClient\.plan\.expert(InfoTitle|Info)?$/,
    /^organization\.gettingStarted\.lead$/,
    // The credits an agency buys from Rerun and the models they run, against its own OpenRouter keys.
    /^organization\.credit\.(info|lead\.(plan|trial)|plan\.title|trial\.steps\.spend|uses\.ai\.title)$/,
    /^organization\.models\.(source\.credits|profiles\.creditsLocked|keys\.line)$/,
    /^organization\.(client\.(credits|ai)\.trial|newClient\.credits\.(locked|noneWithCredit))$/,
    /^errors\.aiLevelNeedsKey$/,
    // What an agency replaces with its own: the characters, and the addresses that never name Rerun.
    /^organization\.(brand\.images|domains|domains\.email)\.info$/,
    /^templates\.library\.empty\./,
]

function maySayRerun(id) {
    return RERUN_NAMESPACES.test(id.split('.')[0]) || RERUN_KEYS.some(pattern => pattern.test(id))
}

export function rerunProblem(id, text) {
    return /\bRerun\b/.test(text) && !maySayRerun(id) ? `${id}: names Rerun, write {brand} (scripts/i18n/brand.mjs lists what may)` : null
}
