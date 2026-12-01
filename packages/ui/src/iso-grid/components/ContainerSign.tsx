import type { CSSProperties } from "react";
import { ISO_DIM_OPACITY, ISO_DIM_MS, TILE_W, isoPosition, tileZ } from "../iso";
import type { Container } from "../types";
import { useStickerIcon } from "./buddy/BuddySticker";

const CARD = 40;
const POST = 26;

export function containerSignPoint(container: Pick<Container, "col_start" | "row_start" | "col_end" | "row_end" | "signAt">) {
  const colStart = Math.min(container.col_start, container.col_end);
  const colEnd = Math.max(container.col_start, container.col_end) + 1;
  const rowStart = Math.min(container.row_start, container.row_end);
  const rowEnd = Math.max(container.row_start, container.row_end) + 1;
  switch (container.signAt ?? "top") {
    case "right":
      return { col: colEnd, row: rowStart };
    case "bottom":
      return { col: colEnd, row: rowEnd };
    case "left":
      return { col: colStart, row: rowEnd };
    case "center":
      return { col: (colStart + colEnd) / 2, row: (rowStart + rowEnd) / 2 };
    default:
      return { col: colStart, row: rowStart };
  }
}

export function ContainerSign({ container, worldOffset }: { container: Container; worldOffset: { left: number; top: number } }) {
  const sign = container.sign;
  const Icon = useStickerIcon(sign?.kind === "icon" ? sign.icon : null);
  if (!sign) return null;
  const point = containerSignPoint(container);
  const foot = isoPosition(point.col, point.row);
  const neutral = container.color.toLowerCase() === "#ffffff" || container.color.toLowerCase() === "#fff";
  const ink = neutral ? "var(--iso-outline-hot)" : container.color;
  const style: CSSProperties = {
    left: foot.left + TILE_W / 2 + worldOffset.left - CARD / 2,
    top: foot.top + worldOffset.top - CARD - POST,
    width: CARD,
    zIndex: tileZ(Math.floor(point.col), Math.floor(point.row)) - 1,
    opacity: container.dimmed ? ISO_DIM_OPACITY : undefined,
    transition: `opacity ${ISO_DIM_MS}ms ease, left 150ms ease-out, top 150ms ease-out`,
  };
  return (
    <div data-box-sign={container.signAt ?? "top"} className="absolute flex flex-col items-center pointer-events-none select-none" style={style} aria-hidden>
      <div
        className="flex items-center justify-center overflow-hidden rounded-md shadow-[0_3px_8px_rgba(0,0,0,0.35)]"
        style={{ width: CARD, height: CARD, background: neutral ? "var(--background)" : container.color, border: `2px solid ${neutral ? ink : "rgba(255,255,255,0.85)"}` }}
      >
        {sign.kind === "icon" ? (
          Icon && <Icon width={CARD * 0.6} height={CARD * 0.6} color={neutral ? ink : "#fff"} />
        ) : sign.kind === "image" ? (
          <img src={sign.src} alt="" draggable={false} className="size-full object-contain p-[3px]" />
        ) : (
          <span className="leading-none" style={{ fontSize: CARD * 0.58 }}>
            {sign.emoji}
          </span>
        )}
      </div>
      <div style={{ width: 2.5, height: POST, background: ink }} />
    </div>
  );
}
