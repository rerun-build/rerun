import { NO_BOX_ROUTES, boxRoutesSchema, type ModelRoute } from '@rerun/contracts'
import { boxRoutesPath } from '../config/paths.js'
import { jsonFileStore } from './json-file-store.js'
import { findConnection } from './registry.js'
import { servesModel } from './resolve.js'

// A missing file is a workspace that set no route, which runs every coworker on its own model. An
// unreadable list routes nothing: every run keeps its own model, as before routes existed.
const routesFile = jsonFileStore(boxRoutesPath, boxRoutesSchema, NO_BOX_ROUTES)
export const readBoxRoutes = routesFile.read
export const writeBoxRoutes = routesFile.write
export const clearBoxRoutes = routesFile.clear

export type RoutesRefusal = { error: string; status: 400 | 404 }

const samePick = (a: ModelRoute['pick'], b: ModelRoute['pick']) => !!a && !!b && a.connectionId === b.connectionId && a.model === b.model

// Each new route model is served by a connection the box holds. A connection that later goes away or
// stops serving the model does not void the route: its runs take the fallback model until it is back,
// and a pick already in `kept` (the routes saved so far) goes through as it is, so the rest of the
// list can still be changed.
export async function refuseRoutes(routes: readonly ModelRoute[], kept: readonly ModelRoute[] = []): Promise<RoutesRefusal | null> {
    for (const route of routes) {
        if (!route.pick || kept.some(saved => samePick(saved.pick, route.pick))) continue
        const connection = await findConnection(route.pick.connectionId)
        if (!connection) return { error: 'connection not found', status: 404 }
        if (!servesModel(connection, route.pick.model)) return { error: `This connection does not offer ${route.pick.model}`, status: 400 }
    }
    return null
}
