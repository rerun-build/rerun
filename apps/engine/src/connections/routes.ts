import { NO_BOX_ROUTES, NO_SPACE_ROUTES, boxRoutesSchema, sameRoutePick, spaceRoutesSchema, withSpaceRoutes, type ModelRoute, type SpaceRoutes } from '@rerun/contracts'
import { boxRoutesPath, spaceRoutesPath } from '../config/paths.js'
import { jsonFileStore } from './json-file-store.js'
import { findConnection } from './registry.js'
import { servesModel } from './resolve.js'

// A missing file is a workspace that set no route, which runs every coworker on its own model. An
// unreadable list routes nothing: every run keeps its own model, as before routes existed.
const routesFile = jsonFileStore(boxRoutesPath, boxRoutesSchema, NO_BOX_ROUTES)
export const readBoxRoutes = routesFile.read
export const writeBoxRoutes = routesFile.write
export const clearBoxRoutes = routesFile.clear

// The routes of the Boxes that have their own. An unreadable file reads as none: every Box follows the
// workspace's routes.
const spaceRoutesFile = jsonFileStore(spaceRoutesPath, spaceRoutesSchema, NO_SPACE_ROUTES)
export const readSpaceRoutes = spaceRoutesFile.read
export const updateSpaceRoutes = spaceRoutesFile.update
export const clearSpaceRoutes = spaceRoutesFile.clear

// Null sends the Box back to the workspace's routes.
export function writeRoutesOfSpace(spaceId: string, routes: ModelRoute[] | null): Promise<SpaceRoutes> {
    return updateSpaceRoutes(spaces => withSpaceRoutes(spaces, spaceId, routes))
}

export type RoutesRefusal = { error: string; status: 400 | 404 }

// Each new route model is served by a connection the box holds. A connection that later goes away or
// stops serving the model does not void the route: its runs take the fallback model until it is back,
// and a pick already in `kept` (the routes saved so far) goes through as it is, so the rest of the
// list can still be changed.
export async function refuseRoutes(routes: readonly ModelRoute[], kept: readonly ModelRoute[] = []): Promise<RoutesRefusal | null> {
    for (const route of routes) {
        if (!route.pick || kept.some(saved => sameRoutePick(saved.pick, route.pick))) continue
        const connection = await findConnection(route.pick.connectionId)
        if (!connection) return { error: 'connection not found', status: 404 }
        if (!servesModel(connection, route.pick.model)) return { error: `This connection does not offer ${route.pick.model}`, status: 400 }
    }
    return null
}
