import type { CoworkerLook } from '@rerun/contracts'
import type { ReactNode } from 'react'
import type { BadgeTone } from '../primitives/badge'
import type { CanvasViewControlsPlacement } from '../CanvasViewControls'
import type { ContainerHandle, ContainerSide, PlacementRefusal } from './iso'

// Canonical isogrid types. The component is generic: it knows no "agents" or "spaces", only Tiles
// (blocks placed on the grid) and Containers (rectangular regions). The consuming apps (ui, landing)
// keep their own vocabulary (agent/space) and map to these types with a small adapter at render time.

export type GridPosition = { col: number; row: number }
export type WorldOffset = { left: number; top: number }

// 'select': tiles are selected and moved. 'draw': a new container is drawn.
export type InteractionMode = 'select' | 'draw'

// Everything a tile renders comes from this config. A preset (see presets.ts) is just a fully resolved
// TileStyle. The effect flags reproduce the historical agent look.
export type TileStyle = {
    // Base colour of the three faces of the iso block.
    color: string
    // Opacity of the whole block (e.g. 0.45 for "offline"). Default: 1.
    opacity?: number
    // Halo colour (drop-shadow) while the tile is raised (hover, selection, ghost).
    glow?: string
    // Colour of the four light walls of a `highlighted` tile. Defaults to `glow`, which only works when
    // the glow is a light: a glow that acts as a shadow (light tile on a light ground) needs its own colour.
    haloColor?: string
    // 'theme': the label, edges and stripes follow the theme instead of being white. For tiles whose
    // face can be light, where white ink would vanish.
    ink?: 'theme'
    // Text centred on the top face.
    label?: string
    // URL of a logo shown at the centre of the top face.
    image?: string
    // CSS filter applied to the logo only. Previews use it just for assets automatically classed as
    // too dark for their tile.
    imageFilter?: string
    // Thickness of the block (height of the side faces) in px. Default: BLOCK_HEIGHT. Smaller = flatter.
    depth?: number
    // Optional effects (the agent preset turns them on according to the status).
    shimmer?: boolean // animated sheen on the faces ("working" status)
    sheen?: boolean // STATIC specular highlight on the top face (metal look); not the same as shimmer
    stripes?: boolean | 'hover' // diagonal stripes; 'hover' = only on hover/selection
    errorPulse?: boolean // pulsing red overlay ("error" status)
    pingRings?: boolean // cyan rings + halo ("waiting_human" status)
    badge?: 'hand' | 'lock' | null // pictogram above the tile
    // Current state of the tile, in plain words. A block's colour cannot be guessed: this text is shown
    // in a pill on hover, and `pinned` adds a second line under the label for a state that must be
    // readable without hovering.
    status?: TileStatus
    // Something this tile is due to do, counted down above it where the hand and the lock sit. A
    // `badge` takes the spot when both are set.
    countdown?: TileCountdown
    // What it finished that you have not opened yet. Shares the countdown's pill, before the delay.
    // The lock takes the spot; the hand moves into the pill instead of hiding it.
    results?: TileResults
    // Draws the tile as a buddy: a thick rounded block with a face, its top in the agent's colour,
    // its name in a frosted label. `true` takes every trait from the tile id; an object pins some.
    buddy?: true | BuddyLook
}

export type BuddyEyes = CoworkerLook['eyes']

export type BuddyMouth = CoworkerLook['mouth']

export type BuddyMaterial = NonNullable<CoworkerLook['material']>

export type BuddyMood = 'idle' | 'working' | 'error' | 'waiting' | 'asleep'

// What makes one buddy look like itself. Anything left out is drawn from the tile id, so a board
// is varied without anyone choosing.
export type BuddyLook = {
    eyes?: BuddyEyes
    mouth?: BuddyMouth
    material?: BuddyMaterial
    // Hex colour the agent wears while it rests.
    color?: string
    // Printed on the top of its block, on the board only.
    sticker?: CoworkerLook['sticker']
    // Pins the mood. Left out, it is read from the tile's effects: an agent that is switched off or
    // offline has no effect to read it from, so its preset says it sleeps.
    mood?: BuddyMood
    // Share of its footprint's width the buddy fills, BUDDY_FOOTPRINT_SHARE when left out. The
    // floor shows around it for the rest.
    footprintShare?: number
}

export type TileCountdown = {
    // Epoch milliseconds.
    at: number
}

export type TileResults = {
    count: number
    // Newest first, one per conversation, every run of one scheduled task folded into one.
    items: TileResultItem[]
}

export type TileResultItem = {
    label: string
    count: number
    // Epoch milliseconds.
    at: number
}

// The status words of the presets, which the board reads in the reader's language. A label a caller
// writes itself (a paused workspace, a lab) has no key and shows as it is.
export type TileStatusLabelKey = 'idle' | 'working' | 'error' | 'offline' | 'waiting_human' | 'disabled' | 'paused' | 'restoring'

export type TileStatus = {
    label: string
    labelKey?: TileStatusLabelKey
    // Tone of the hover pill. Match it to `TileStyle.color`: it ties the block's colour to the word that
    // names it.
    tone: BadgeTone
    pinned?: TilePinnedStatus
}

export type TileStatusIcon = 'hand' | 'warning'

// The second line under the label, on the tile's face. It does not always repeat the hover word:
// there is little room, and a pictogram followed by a number says more than a truncated phrase.
export type TilePinnedStatus = {
    label?: string
    labelKey?: TileStatusLabelKey
    icon?: TileStatusIcon
    count?: number
    spinner?: boolean
}

export type Tile = {
    id: string
    position: GridPosition // anchor = north cell (top corner) of the footprint
    span?: number // N×N footprint of the tile (1, 2, 3…); default DEFAULT_SPAN (=2)
    containerId?: string // when set, bounds drag/placement to inside this container
    style: TileStyle
    selectable?: boolean // gates selection; default: true when onTileSelect is given
    draggable?: boolean // gates dragging; default: true when onTileMove is given
    // Emphasis: a halo of light breathes around the block, side faces included. The tile keeps its
    // colour, height and place. It is an emphasis, not a status, and independent of selection (a tile can
    // be both). Colour = `style.glow`, otherwise the grid's neutral light.
    highlighted?: boolean
    // Pulled back: the tile fades behind what the scene highlights, without moving or changing colour.
    // The opposite of `highlighted`, not to be confused with `style.opacity`, which states the tile's own
    // condition (offline): this one only says attention is elsewhere, and lights up again as soon as it
    // is not. Links touching it follow.
    dimmed?: boolean
    // The tile has just appeared on the grid: plays the landing animation (fade + slide down) once. The
    // host sets this flag transiently, then clears it (see justPlacedAgentId).
    justPlaced?: boolean
    // Delays this tile's landing (ms), to lay a board down in a cascade instead of all at once. No effect
    // unless justPlaced is set.
    dropDelay?: number
    // Accessible name (screen readers, keyboard focus). Built by the app from its own vocabulary (e.g.
    // "agent name, status"), since the package knows nothing about "agent".
    ariaLabel?: string
}

// 'placeholder' = inviting "ghost" block (animated dots, centred label) for a container that does not
// exist yet. 'loading' = the same ghost while it is being created (spinner, not clickable), until the real
// space is inserted. Default: 'default'.
export type ContainerVariant = 'default' | 'placeholder' | 'loading'
export type ContainerDropStyle = 'fade' | 'draw'

export type Container = {
    id: string
    label: string | null
    color: string
    col_start: number
    row_start: number
    col_end: number
    row_end: number
    variant?: ContainerVariant
    // Text shown at the centre of the 'placeholder' variant (product copy supplied by the host).
    placeholderLabel?: string
    // Invitation placed at the centre of a real container, which keeps its label, handles and "+": the
    // 'placeholder' variant removes them all, as it is only for a container that does not exist.
    cta?: string
    // What this `cta` gives to see: the pill cycles through these phrases at rest, and only says the `cta`
    // itself on hover.
    ctaExamples?: string[]
    // The `cta` is there but closed to this viewer: the pill is muted, and its hover reads `cta`
    // (the reason, from the host) without the arrow of an action.
    ctaDisabled?: boolean
    // The viewer may look at this container, not change it: no resize handles, no grip to move it,
    // and no tile placed or dropped in it (see onTileMoveRefused).
    readOnly?: boolean
    // Accessible name of the container (screen readers, keyboard focus), supplied by the host app.
    ariaLabel?: string
    // Pulls the whole container back, footprint and standing label included (see Tile.dimmed).
    dimmed?: boolean
    // The container has just appeared: plays its entrance animation once. Counterpart of Tile.justPlaced,
    // but the footprint does not fall from the sky: it is drawn in place.
    justPlaced?: boolean
    // Delays this entrance (ms), to lay several containers down in a cascade. No effect unless justPlaced
    // is set.
    dropDelay?: number
    // 'fade' (default): the footprint opens from its centre. 'draw': its outline is traced first, then the
    // floor and the label follow. For a scripted scene that must show a Box being created.
    dropStyle?: ContainerDropStyle
    // Duration of this entrance (ms). Default 380, the real board's value, where a created Box must be
    // there at once; a scene that tells a story takes as long as it likes.
    dropDuration?: number
    // The container is drawn but does not exist: its solid outline gives way to a scrolling dotted one,
    // like the ghost of a container not yet created. For previews only, where a footprint rendered like a
    // real one would read as a region already set up.
    ghost?: boolean
}

// Link between two tiles. 'beam' (default) = animated "circuit" cable (live agent-to-agent call).
// 'cable' = small, thin, discreet cable run by an intermittent comet of current (e.g. a service tile
// connected to an agent).
// appearDelay delays the cable's tracing (ms): it plugs in once its tile has landed, instead of existing
// under it while it is still falling.
// A link has no pulling back of its own: it takes that of its ends (see Tile.dimmed), a cable being no
// more present than the most faded end it is plugged into.
// `color` forces the link's tint. By default a beam takes the colour of its source's container, which
// ties it visually to the region the call starts from; a scene whose containers are all white (the
// product's board renders them so) then gets a white link on a white ground, with no other way to rescue
// it.
export type TileLink = { source: string; target: string; variant?: 'beam' | 'cable'; appearDelay?: number; color?: string }

// Bubble shown above a tile, like a message between two colleagues: the speaker's name, then the
// message, and a tail pointing at its tile. Rendering and expiry live in the package.
export type TileToast = {
    id: string
    tileId: string
    message: string
    author?: string
}

export type ContainerRect = { colStart: number; rowStart: number; colEnd: number; rowEnd: number }
// The 4 corners (resize handles) and the 4 faces of the diamond: defined with the geometry, in iso.ts,
// and re-exported here so consumers have a single entry point.
export type { ContainerHandle, ContainerSide }
export type ResizePatch = Partial<Pick<Container, 'col_start' | 'row_start' | 'col_end' | 'row_end'>>
export type ContainerCellRect = Pick<Container, 'col_start' | 'row_start' | 'col_end' | 'row_end'>

export type IsoCamera = { pan: { x: number; y: number }; zoom: number }

// Order to centre the view on a tile. `insetRight` (screen px) is the width the host covers on the right
// edge of the canvas, a side panel for instance: the tile is centred in what stays visible, not under
// the panel.
export type IsoFocusRequest = { tileId: string; nonce: number; insetRight?: number }

// View order from the host (the board's keyboard): a one-step zoom, or framing a container.
// `insetRight` means the same as in IsoFocusRequest.
export type IsoViewRequest = { nonce: number } & ({ kind: 'zoomIn' | 'zoomOut' } | { kind: 'fitContainer'; containerId: string; insetRight?: number })

export type FrameInset = { left: number; right: number }

export type IsoGridProps = {
    // Data
    tiles: Tile[]
    containers: Container[]
    liveLinks?: TileLink[]
    // "Live" toasts anchored above their tile. The package handles the animation and auto-expiry (see
    // onToastExpire); the host just pushes and purges the list.
    toasts?: TileToast[]

    selectedTileId?: string | null
    selectedContainerId?: string | null
    placingTileId?: string | null
    // Turns on placement mode for a new "draft" tile (not created yet, so without an id). Placement is
    // on as soon as placingTileId OR placing is set.
    placing?: boolean
    // Look and footprint of a draft's placement ghost.
    placingTile?: { span?: number; style: TileStyle }
    // Restricts placement to this single container: placing elsewhere is invalid (red ghost). Used to chain
    // several placements in one region. Default: null = any container.
    placementContainerId?: string | null
    // Onboarding: bounds the placement ghost inside the target container (it cannot leave it, so it is
    // always valid). Default: false = free placement.
    clampPlacementToContainer?: boolean
    mode?: InteractionMode

    showLinks?: boolean
    worldAnchor?: { left: string; top: string }
    initialPan?: { x: number; y: number }
    initialZoomDesktop?: number
    initialZoomMobile?: number
    // Framing restored by the host (e.g. localStorage). Takes precedence over initialPan/initialZoom* and
    // disables the mobile adjustment: it is a framing the user chose, not a default.
    // Read at mount only. To reframe afterwards, go through `camera`.
    initialCamera?: IsoCamera | null
    // Framing **driven** by the host, re-read whenever its value changes: a scene that changes shot from
    // one step to the next does it here. Takes precedence over initialCamera / initialPan / initialZoom*,
    // and like them disables the mobile adjustment and fitToContent: the host owns the framing, a
    // ResizeObserver must not overwrite its shot.
    //
    // Compared by **value** (zoom, pan.x, pan.y), not identity: recomputing it on every render triggers
    // nothing. The first framing is set without a transition. The pan is clamped to the navigable area like
    // every other framing path; the zoom is not.
    //
    // A manual reframe (the "recenter" button) is not undone until the host sends a different camera, and
    // onCameraChange does not emit what the host itself just asked for.
    camera?: IsoCamera | null
    // Duration (ms) of the move played when `camera` changes. 0 = instant jump. Ignored under
    // prefers-reduced-motion, where the camera always jumps. Default: 620.
    cameraTransitionMs?: number
    // Fits the content to the container's real size, at mount and on every resize, and caps the zoom at
    // initialZoomDesktop. Default: false. Replaces initialPan/initialZoom* when the container is fluid and
    // no fixed value can suit every width. Disabled by initialCamera and camera, dropped as soon as the
    // user frames the view themselves. Changing content never triggers the fit again: the camera only
    // moves when the container does.
    fitToContent?: boolean
    // Reframe **requested** by the host: on every change of value, the view fits to content again, exactly
    // like the "recenter" button. An order, not a state, hence a counter: two identical requests must play
    // twice. The value at mount is ignored, it would overwrite the framing restored by initialCamera.
    recenterSignal?: number
    // Bands of the frame (screen px) that the host covers with its own layer: framing (recenter,
    // fitToContent) leaves them aside and centres the content in what remains. A change replays
    // fitToContent, never a recenter, which stays an order from the host.
    frameInset?: FrameInset
    // Centres the view on a tile, raising the zoom to initialZoomDesktop if it was lower. Same contract as
    // recenterSignal: a change of `nonce` fires, the value at mount is ignored. A missing or unplaced tile
    // moves nothing.
    focusRequest?: IsoFocusRequest | null
    // Zooms one step like the pill's buttons, or frames a whole container, standing label included. Same
    // contract as focusRequest; a missing container moves nothing.
    viewRequest?: IsoViewRequest | null
    mask?: string | false
    drawColor?: string
    canDraw?: boolean
    className?: string
    // Freezes every animation of the board. For a board the host knows is covered (full-screen panel,
    // dialog) or unwatched (unfocused window); outside the viewport and with a hidden tab, the grid
    // already freezes by itself.
    paused?: boolean
    // For a board whose tiles follow their coworkers' runs live: a buddy at rest closes its eyes.
    // Left out by a scene, a capture or a preview, whose moods are staged.
    closesEyesAtRest?: boolean
    // Pan/zoom on scroll (wheel/trackpad) + touch pan/pinch. Default: true (UI app behaviour).
    // Set to false so the page scrolls normally over the grid.
    scrollGestures?: boolean
    // No pan or zoom, by mouse or finger: the camera belongs to the host alone. Implies scrollGestures
    // false.
    locked?: boolean
    // Shows the "Recenter" button (fit-to-content) in the canvas corner. Default: false, so as not to
    // clutter read-only uses (marketing backgrounds, previews).
    showViewControls?: boolean
    // The corner where the pill sits. Separate from `showViewControls`, which also tightens the navigation
    // bounds around the content and so must not be used to move it.
    viewControlsPlacement?: CanvasViewControlsPlacement
    viewControlsClassName?: string

    // Interactive callbacks: their presence turns the feature on; omitting them = read-only
    onTileSelect?: (id: string | null) => void
    onContainerSelect?: (id: string | null) => void
    onConfirmPlacement?: (pos: GridPosition) => void
    // A placement tap or click outside every container, in a container that is not a target, or on
    // a placed tile: nothing is placed, and the host says why.
    onPlacementRefused?: (refusal: PlacementRefusal) => void
    // `containerId` is the container the tile landed in, which may not be the one it left.
    onTileMove?: (id: string, pos: GridPosition, containerId?: string) => void
    // A tile pulled while it is not draggable, or dropped in a `readOnly` container: it stays where
    // it was, and the host says why.
    onTileMoveRefused?: (id: string) => void
    onTileContextMenu?: (id: string, x: number, y: number) => void
    onResizeContainerLocal?: (id: string, patch: ResizePatch) => void
    onResizeContainerCommit?: (id: string) => void
    onResizingContainerChange?: (id: string | null) => void
    // Move of a whole container, grabbed by its floor (long press with a finger). Called on drop only,
    // with its arrival rect, when it overlaps neither another container nor a tile that is not its own.
    // Its tiles move by the same delta: the host translates them itself, the package only shows it.
    onContainerMove?: (id: string, rect: ContainerCellRect) => void

    // Emissions toward the dialogs/menus owned by the host app
    onCreateContainerRequest?: (rect: ContainerRect) => void
    // Adds a neighbouring container from a face of the hovered/selected container. Providing this callback
    // makes a "+" appear on each of the 4 faces.
    onContainerAdd?: (id: string, side: ContainerSide) => void
    // Rect a click on that "+" would produce: used to draw its ghost on hover. The host owns the placement
    // rule (size, gap, avoidance), the package only shows it.
    containerAddPreview?: (id: string, side: ContainerSide) => ContainerRect | null
    // Accessible name of the "+" (the package knows nothing of the host's vocabulary).
    containerAddLabel?: string
    onContainerContextMenu?: (id: string, x: number, y: number) => void

    // Current pan/zoom on every change. Called at high frequency during a gesture: the host must throttle
    // and above all not trigger a setState.
    onCameraChange?: (camera: IsoCamera) => void

    // Called when a toast has finished its cycle (enter, hold, exit): the host removes it from its state.
    onToastExpire?: (id: string) => void

    // Multiplayer cursors. World position (coords of the transformed layer) of the local pointer on every
    // move, null when it leaves the grid: the host broadcasts via Realtime.
    onPointerWorldMove?: (world: { x: number; y: number } | null) => void
    // Overlay rendered INSIDE the transformed world layer (so subject to pan/zoom). Receives the current
    // zoom so the host can counter-scale its elements and keep a constant screen size.
    worldOverlay?: (zoom: number) => ReactNode
    // A card opened above a tile kept under the pointer a moment, and kept open while the pointer is on it.
    // `null` for a tile that has nothing to show. Never on a touch screen, which has no hover.
    renderTileHover?: (tileId: string) => ReactNode
}
