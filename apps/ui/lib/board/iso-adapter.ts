// Business to generic adapter: maps the app's domain objects (agent/space/session) to the isogrid
// generic types (Tile/Container/TileLink). The package only knows tiles & containers; all the
// "agent" semantics live here.

import type { AgentCallLink } from '@rerun/contracts'
import { SPACE_COLOR, agentTileStyle, disabledAgentTileStyle, wearLook } from '@rerun/ui/iso-grid'
import { englishKitTranslator, type KitTranslator } from '@rerun/ui/locale'
import type { Container, Tile, TileCountdown, TileLink, TileResults, TileStyle } from '@rerun/ui/iso-grid'
import type { WorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { type IsoAgent, type SessionEntry, type SpacePublic } from './types'
import { isPlaced } from './iso'

// A tile = a 2×2 agent, styled by its status. Unplaced agents are not draggable. A switched-off
// agent ignores its status: it is not running, whatever its last session says. `attentionCount` =
// what that agent's "To handle" tab holds, put on its face when it awaits an answer. The diamond is
// not read by screen readers, hence the reminder in the ariaLabel.
// A paused workspace has every agent off with its machine archived; a restoring one is bringing
// them back. Either way the tile says so instead of the agent's own last state.
function pausedAgentTileStyle(name: string, access: Exclude<WorkspaceAccess, 'live'>): TileStyle {
    const locked = disabledAgentTileStyle(name)
    if (access === 'paused') return { ...locked, status: { label: 'Paused', labelKey: 'paused', tone: 'neutral' } }
    return { ...locked, badge: null, opacity: 0.55, status: { label: 'Restoring', labelKey: 'restoring', tone: 'neutral', pinned: { label: 'Restoring', labelKey: 'restoring', spinner: true } } }
}

// `nextRun` is the agent's soonest scheduled run. One that is switched off or unreachable runs
// nothing, so it announces nothing. `results` is what it finished that you have not opened, held
// back while it works on the next thing. `t` writes what a screen reader says of the tile.
export function tileFromAgent(a: IsoAgent, justPlaced = false, attentionCount = 0, access: WorkspaceAccess = 'live', nextRun: TileCountdown | null = null, results: TileResults | null = null, t: KitTranslator = englishKitTranslator): Tile {
    const disabled = !!a.disabledAt || access !== 'live'
    const style = wearLook(access !== 'live' ? pausedAgentTileStyle(a.name, access) : disabled ? disabledAgentTileStyle(a.name) : agentTileStyle(a.status, a.name, attentionCount), a.look)
    const countdown = !disabled && a.status !== 'offline' ? nextRun : null
    const shownResults = !disabled && a.status !== 'working' && results && results.count > 0 ? results : null
    const state = t(`isoGrid.status.${access === 'paused' ? 'paused' : access === 'restoring' ? 'restoring' : disabled ? 'disabled' : a.status}`)
    return {
        id: a.id,
        position: a.position,
        span: 2,
        containerId: a.spaceId,
        style: countdown || shownResults ? { ...style, ...(countdown && { countdown }), ...(shownResults && { results: shownResults }) } : style,
        selectable: true,
        draggable: isPlaced(a.position),
        justPlaced,
        ariaLabel: t('isoGrid.tileAria', { name: a.name, state, toHandle: disabled ? 0 : attentionCount, results: shownResults?.count ?? 0 }),
    }
}

export function containerFromSpace(s: SpacePublic, t: KitTranslator = englishKitTranslator): Container {
    const label = s.name || t('isoGrid.untitledBox')
    return {
        id: s.id,
        label,
        color: SPACE_COLOR,
        col_start: s.col_start,
        row_start: s.row_start,
        col_end: s.col_end,
        row_end: s.row_end,
        ariaLabel: t('isoGrid.boxAria', { name: label }),
    }
}

// "Live" links: real calls (liveLinks) + sessions in progress (working + origin). The package
// dedupes and filters absent/unplaced tiles, so they can simply be concatenated.
export function linksFromSessions(sessions: SessionEntry[], live: AgentCallLink[]): TileLink[] {
    const out: TileLink[] = []
    for (const l of live) out.push({ source: l.source, target: l.target })
    for (const s of sessions) if (s.status === 'working' && s.originAgentId) out.push({ source: s.originAgentId, target: s.agentId })
    return out
}
