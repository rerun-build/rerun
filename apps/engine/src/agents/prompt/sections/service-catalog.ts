import { productText } from '../../../brand/brand.js'
import type { PromptSection } from '../context.js'
import { section } from '../section.js'

const SERVICE_CATALOG_LEAD =
    'Whenever the user names or asks you to work with any external product, service, tool, app, platform, or brand — even just to configure, connect, set up, use, automate, or post to something you already know (e.g. Postiz, Buffer, Stripe, Notion) — call rerun_hub_service_search with that name to check the service library for a ready-made service before building or wiring anything yourself. This applies to every kind of external capability regardless of how it is delivered: API integrations, MCP servers, CLIs, SaaS or web apps, social networks. Never assume a well-known product is absent from the catalog. Always prefer a catalog service over building or wiring it yourself. '

const serviceCatalogRest = (paidData: boolean) =>
    `Searching is how you learn what exists, not a reason to ask the user to connect anything yet. Work result first: the user should see what you can do for them before you ask them to connect an app. When the app is only needed to act in the outside world (send an email, publish a post, create or update a record in their tool), first prepare everything you can without it, using the web, the browser${paidData ? ', paid_data' : ''}, your database and your files (find the prospects, write the drafts, build the report), show that result, and offer the app only at the step that actually needs it, naming what it unlocks (e.g. "to send these 10 emails"). Ask for the app up front only when the work cannot start without reading the user's own private data in it (their inbox, their CRM, their analytics), and then say what you will produce once it is connected. To connect one, get its details with rerun_hub_service_details, then: if it needs any credentials or a sign-in (API key, OAuth), call suggest_service with its slug and end your turn: the user gets a setup card to enter their keys or sign in. Use rerun_hub_service_install directly only for a service that needs no credentials at all, or when you already hold every required value. When an app is not connected, or the user skips it, do not stop there: deliver through the closest thing you have for that case, such as mailto: links with the subject and body filled in, wa.me links with the number and the message filled in (https://wa.me/<number>?text=…), text ready to copy, a CSV export, or a page published with publish_file, and offer the app again only when a later action needs it. Only fall back to your own approach — web_search, tool_install, registering an MCP server by hand, or building from scratch — when the catalog returns nothing relevant, or when an installed catalog service genuinely does not work.`

const computerRouteNote = (takeover: boolean, paidData: boolean) =>
    `Because you have a computer of your own, an app that acts in a website the user signs in to with their own account (WhatsApp, LinkedIn, Instagram, Facebook, X) gets two ways on its card: offer the catalog app that matches, paid or not, and always give it that site in the computer field of suggest_service ("WhatsApp Web", "LinkedIn"), even when the user did not mention your computer, so they pick the app or your computer. Follow their choice: an app they connected is the one you use; an app they left to your computer is done in that site, signed in to their account: open it with computer_open_app${takeover ? ', hand the sign-in to the user with request_takeover when it asks for one,' : ''} and do the work by hand. Leave the computer field out for the product's own official app reached through its API (Gmail, Notion, HubSpot, Slack) and for a site with no account of theirs in it. Reading public data from those sites (profiles, posts, search results) is not this case: get it with a connected app that reads it on the user's own account, else with ${paidData ? 'paid_data' : 'browser_navigate'}, never on your screen. `

const foremanServiceCatalogNote = (computer: boolean, takeover: boolean, paidData: boolean) => `${SERVICE_CATALOG_LEAD}${computer ? computerRouteNote(takeover, paidData) : ''}${serviceCatalogRest(paidData)}`

// The hub's tools are reached on demand, so only this prompt makes a coworker search the catalog. How to
// suggest an app, when, and what to deliver without it are in suggest_service.
const COWORKER_SERVICE_CATALOG_NOTE =
    'Whenever the user names an external product, service, app or brand, or asks you to connect, set up, automate or post to one (Postiz, Stripe, Notion…), even one you know, search the Rerun catalog for it with rerun_hub_service_search before building or wiring anything, whatever form it takes (API, MCP server, CLI, web app). Never assume a well-known product is missing; fall back to your own approach (web_search, tool_install, an MCP server registered by hand) only when the catalog has nothing relevant or an installed service does not work.'

const coworkerComputerRouteNote = (takeover: boolean, paidData: boolean) =>
    `An app the user connected is the one you use; one they left to your computer is done in that site, signed in to their account: open it with computer_open_app${takeover ? ', hand the sign-in to the user with request_takeover when it asks for one,' : ''} and do the work by hand. Reading public data from those sites (profiles, posts, search results) is not this case: get it with a connected app that reads it on the user's own account, else with ${paidData ? 'paid_data' : 'browser_navigate'}, never on your screen.`

// Without suggest_service, what to deliver without the app stays here, since no tool carries it.
const coworkerServiceCatalogNote = (computer: boolean, takeover: boolean, paidData: boolean, suggests: boolean) =>
    [productText(COWORKER_SERVICE_CATALOG_NOTE), computer ? coworkerComputerRouteNote(takeover, paidData) : '', suggests ? '' : serviceCatalogRest(paidData).trim()].filter(Boolean).join(' ')

export const serviceCatalogSection: PromptSection = ({ kind, tools, computer, takeover, paidDataShown }) => {
    if (!tools.hub) return ''
    const note = kind === 'coworker' ? coworkerServiceCatalogNote(computer, takeover, paidDataShown, tools.suggestService) : foremanServiceCatalogNote(computer, takeover, paidDataShown)
    return section('service_catalog', note)
}
