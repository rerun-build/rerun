'use client'

import { IsoGrid } from '@rerun/ui/iso-grid'
import { useMemo, type Ref } from 'react'

import { containerFromSpace, tileFromAgent } from '@/lib/board/iso-adapter'
import { CARD_BACKGROUND } from '@/lib/og/size'
import { SceneWatermark } from './SceneWatermark'
import type { WorkspaceScene } from '@/lib/scenes/workspace-scene'

// The frame exactly as it will be captured: the board at the scene's size, signed by the brand
// badge, with no affordance. The tiles go through the real board's adapter, so what comes out of
// here is what the app draws, statuses, Boxes and links included.
export function WorkspaceSceneStage({ scene, stageRef }: { scene: WorkspaceScene; stageRef?: Ref<HTMLDivElement> }) {
    const tiles = useMemo(() => scene.agents.map(agent => tileFromAgent(agent)), [scene.agents])
    const containers = useMemo(() => scene.spaces.map(space => containerFromSpace(space)), [scene.spaces])

    return (
        <div
            ref={stageRef}
            // The theme is always named, never absent: custom properties are inherited, so a light island
            // placed in the admin (forced dark) would pick up the dark palette.
            className={`${scene.theme} relative overflow-hidden`}
            style={{ width: scene.width, height: scene.height, background: CARD_BACKGROUND[scene.theme] }}
        >
            <IsoGrid tiles={tiles} containers={containers} liveLinks={scene.links} camera={scene.camera} cameraTransitionMs={0} scrollGestures={false} selectedTileId={null} />
            <SceneWatermark />
        </div>
    )
}
