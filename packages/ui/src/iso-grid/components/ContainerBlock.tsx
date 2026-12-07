"use client";

import { type CSSProperties, memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ISO_DIM_MS, ISO_DIM_OPACITY, containerDiamond } from "../iso";
import type { Container, ContainerHandle } from "../types";
import { Spinner } from "../../primitives/spinner";

type Point = { x: number; y: number };

const HANDLES = ["top", "right", "bottom", "left"] as const;

// The two neighbouring tips of each diamond tip (cycle top → right → bottom → left).
const HANDLE_NEIGHBORS: Record<ContainerHandle, readonly [ContainerHandle, ContainerHandle]> = {
  top: ["left", "right"],
  right: ["top", "bottom"],
  bottom: ["right", "left"],
  left: ["bottom", "top"],
};

const BRACKET_LEN = 13;
// On a 1x1 space, two arms of fixed length would cover almost the whole edge (31.3 units) and the
// corner would read as a full outline: they are capped to leave a gap in the middle of each edge.
const BRACKET_MAX_RATIO = 0.2;
// The outline of the selected space is already a solid white stroke: a corner sitting on the edge
// would blend into it, so it is pulled inside. The gap is PERPENDICULAR to the edges: the diamond tips
// do not share one angle (26.57° left and right, 63.43° top and bottom), so a constant offset along
// the bisector would give gaps twice as large at the top and bottom.
const BRACKET_GAP = 4.5;

// The label is a panel STANDING on the top-left edge of the diamond: the vertical plane of the iso
// scene. rotate(-26.565) skewX(-26.565) = matrix(0.894427, -0.447214, 0, 1.118034): the text x axis
// follows the edge (iso direction 2:-1) and its y axis stays strictly vertical on screen, so letter
// stems are upright. The shear this causes only reads as perspective above a certain size: below
// ~16px it turns into a fake italic, hence LABEL_FONT_SIZE, which must not be lowered.
const LABEL_STANDING_TRANSFORM = "rotate(-26.565) skewX(-26.565)";
const LABEL_FONT_SIZE = 18;
// `along` runs along the edge, `above` is a true screen height (the y axis of the standing frame is
// vertical), so the word lifts off the ground by the same distance along its whole length.
const LABEL_OFFSET = { along: 7, above: 10 };

function bracketPath(corner: Point, a: Point, b: Point) {
  const unit = (to: Point) => {
    const dx = to.x - corner.x;
    const dy = to.y - corner.y;
    const d = Math.hypot(dx, dy);
    return { x: dx / d, y: dy / d, len: Math.min(BRACKET_LEN, d * BRACKET_MAX_RATIO) };
  };
  const ua = unit(a);
  const ub = unit(b);

  const bisectorLen = Math.hypot(ua.x + ub.x, ua.y + ub.y);
  const bisector = { x: (ua.x + ub.x) / bisectorLen, y: (ua.y + ub.y) / bisectorLen };
  // Sine of the half angle at the apex: the bisector and an edge are both unit vectors.
  const sinHalfAngle = Math.abs(bisector.x * ua.y - bisector.y * ua.x);
  const offset = BRACKET_GAP / sinHalfAngle;
  const tip = {
    x: corner.x + bisector.x * offset,
    y: corner.y + bisector.y * offset,
  };

  const arm = (u: { x: number; y: number; len: number }) => `${tip.x + u.x * u.len},${tip.y + u.y * u.len}`;
  return { d: `M ${arm(ua)} L ${tip.x},${tip.y} L ${arm(ub)}`, tip };
}

// The pill answers its own hover on top of its host's: it is what the cursor aims at, and hovering
// the Box alone does not say the cursor is on it. The click is not handled here, it bubbles up to the
// board, which selects the Box.
function usePillHover() {
  const [over, setOver] = useState(false);
  return { over, bind: { "data-over": over ? "" : undefined, onPointerEnter: () => setOver(true), onPointerLeave: () => setOver(false) } };
}

// Arabic letters join and both scripts run right to left: cut letter by letter in the left-to-right
// board, the word comes out detached and reversed. The text decides, not the language of the page: an
// untranslated label stays left to right.
const RIGHT_TO_LEFT_SCRIPT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;

// Arabic, Hebrew and Chinese glyphs go past the one-em line a Latin letter is cut to.
const TALL_SCRIPT = /[\u0590-\u08ff\u3000-\u9fff\ufb1d-\ufdff\ufe70-\uffef]/;

function textDirection(text: string) {
  return RIGHT_TO_LEFT_SCRIPT.test(text) ? "rtl" : undefined;
}

// The pill at the centre of the diamond, each letter of which flips when its host is hovered: the
// onboarding ghost, or a real Box that carries a `cta`.
function CenterPill({ center, label, hot: hostHot, disabled = false }: { center: Point; label: string; hot?: boolean; disabled?: boolean }) {
  const { over, bind } = usePillHover();
  const hot = hostHot || over;
  const direction = textDirection(label);
  const pieces = direction === "rtl" ? [label] : label.split("");
  return (
    <div
      className="iso-placeholder-label absolute"
      data-hot={hot ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      {...bind}
      style={{
        left: center.x,
        top: center.y,
        transform: "translate(-50%, -100%)",
      }}
    >
      <div className="iso-placeholder-label-inner flex items-center justify-center whitespace-nowrap px-3 py-[6px]">
        <span dir={direction} className="iso-pill-text text-[8px] leading-none">
          {pieces.map((ch, i) => (
            <span key={i} className={TALL_SCRIPT.test(label) ? "iso-swap-letter iso-swap-tall" : "iso-swap-letter"}>
              <span
                className="iso-swap-letter-inner"
                style={{ transitionDelay: `${i * 12}ms` }}
              >
                <span>{ch === " " ? "\u00A0" : ch}</span>
                <span className="iso-pill-text-strong">
                  {ch === " " ? "\u00A0" : ch}
                </span>
              </span>
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}

// Each pill draws its own delay on every turn: with a fixed period, the empty Boxes of a board
// would all tick in unison.
const CTA_ROLL_MIN_MS = 2400;
const CTA_ROLL_SPREAD_MS = 3600;

// The pill of a real Box with something to offer: at rest it scrolls through its examples, on hover
// it stops on the action. `still` freezes the scrolling and removes the animations, which the board's
// pause would otherwise leave stuck on an invisible line.
function CtaTicker({ center, label, examples, hot: hostHot, still, disabled = false }: { center: Point; label: string; examples: string[]; hot: boolean; still: boolean; disabled?: boolean }) {
  const { over, bind } = usePillHover();
  const hot = hostHot || over;
  const [index, setIndex] = useState(0);
  const text = hot ? label : examples[index % examples.length];
  const [line, setLine] = useState<{ current: string; previous: string | null }>({ current: text, previous: null });
  if (line.current !== text) setLine({ current: text, previous: line.current });

  const lineRef = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    if (lineRef.current) setWidth(lineRef.current.offsetWidth + 1);
  }, [line.current]);

  const rolling = !hot && !still && examples.length > 1;
  useEffect(() => {
    if (!rolling) return;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => {
        setIndex(i => i + 1);
        schedule();
      }, CTA_ROLL_MIN_MS + Math.random() * CTA_ROLL_SPREAD_MS);
    };
    schedule();
    return () => clearTimeout(timer);
  }, [rolling]);

  return (
    <div
      className="iso-placeholder-label absolute"
      data-hot={hot ? "" : undefined}
      data-still={still ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      {...bind}
      style={{
        left: center.x,
        top: center.y,
        transform: "translate(-50%, -100%)",
      }}
    >
      <div className="iso-placeholder-label-inner flex items-center justify-center whitespace-nowrap px-3 py-[5px] text-[8px]">
        <span className="iso-cta-window" style={{ width }}>
          {line.previous !== null && (
            <span key={`out-${line.previous}`} dir={textDirection(line.previous)} className="iso-cta-line iso-cta-line-out iso-pill-text" aria-hidden>
              {line.previous}
            </span>
          )}
          <span key={line.current} ref={lineRef} dir={textDirection(line.current)} className={`iso-cta-line iso-cta-line-in ${hot ? "iso-pill-text-strong" : "iso-pill-text"}`}>
            {line.current}
            {hot && !disabled && (
              <svg className="iso-cta-arrow" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M2 6h8M6.5 2.5 10 6l-3.5 3.5" />
              </svg>
            )}
          </span>
        </span>
      </div>
    </div>
  );
}

type ContainerBlockProps = {
  container: Container;
  worldOffset: { left: number; top: number };
  selected: boolean;
  // Highlighted while a tile is being placed: marks the container the hovered tile targets.
  highlighted?: boolean;
  // Resize handle being hovered or dragged.
  activeHandle?: ContainerHandle | null;
  resizing?: boolean;
  // The cursor is on the container: its `cta` pill reacts to it, since the wrapper ignores the pointer.
  hovered?: boolean;
  // Board paused, off screen or in reduced motion: the `cta` pill stops scrolling.
  still?: boolean;
  // Keyboard/click activation of the 'placeholder' variant (focusable and operable by keyboard
  // instead of relying on the IsoGrid pointer hit-test).
  onActivate?: () => void;
  // The container changes cell under the user's hand, or returns to it: it glides at the same pace
  // as its tiles instead of jumping ahead of them.
  glide?: boolean;
};

export const ContainerBlock = memo(function ContainerBlock({ container, worldOffset, selected, highlighted = false, activeHandle = null, resizing = false, hovered = false, still = false, onActivate, glide = false }: ContainerBlockProps) {
  const labelGradientId = `iso-space-label-${useId()}`;

  const { path, bounds, corners, brackets } = useMemo(() => {
    const { path: svgPath, bounds: diamondBounds, corners: cornerPositions } = containerDiamond(container, worldOffset);

    const bracketPaths = {} as Record<ContainerHandle, ReturnType<typeof bracketPath>>;
    for (const handle of HANDLES) {
      const [a, b] = HANDLE_NEIGHBORS[handle];
      bracketPaths[handle] = bracketPath(cornerPositions[handle], cornerPositions[a], cornerPositions[b]);
    }

    return { path: svgPath, bounds: diamondBounds, corners: cornerPositions, brackets: bracketPaths };
  }, [container, worldOffset]);

  const zIndex = Math.min(container.col_start, container.col_end) + Math.min(container.row_start, container.row_end) + 9000;

  // 'placeholder' variant: an inviting ghost container. Selection (click) is handled by the IsoGrid
  // like any container; the host app intercepts the id to open its creation dialog.
  if (container.variant === "placeholder") {
    // The iso diamond is symmetric: the centre of its bounding box is its centre.
    const center = { x: bounds.width / 2, y: bounds.height / 2 };
    const placeholderLabel = container.placeholderLabel ?? "";
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={placeholderLabel}
        className="iso-placeholder absolute rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/70"
        style={{
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
          zIndex,
          pointerEvents: "auto",
          cursor: "pointer",
        }}
        onClick={onActivate}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onActivate?.();
          }
        }}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <svg
          className="absolute inset-0 overflow-visible"
          width={bounds.width}
          height={bounds.height}
          viewBox={`0 0 ${bounds.width} ${bounds.height}`}
        >
          <path
            className="iso-placeholder-glow"
            d={path}
            fill="none"
            strokeWidth={2}
          />
          <path
            className="iso-placeholder-outline"
            d={path}
            strokeWidth={1.5}
            strokeDasharray="6 5"
            strokeLinejoin="round"
          />
        </svg>

        <CenterPill center={center} label={placeholderLabel} />
      </div>
    );
  }

  // 'loading' variant: the same ghost as the placeholder, while the agent is being created (until
  // the real space is inserted). Not clickable (pointer-events none), spinner and static label in the
  // centre. Reuses the placeholder's continuous animations (scrolling dashes, pill shine).
  if (container.variant === "loading") {
    const center = { x: bounds.width / 2, y: bounds.height / 2 };
    const loadingLabel = container.placeholderLabel ?? "";
    return (
      <div
        className="iso-placeholder absolute"
        style={{
          left: bounds.left,
          top: bounds.top,
          width: bounds.width,
          height: bounds.height,
          zIndex,
          pointerEvents: "none",
        }}
      >
        <svg
          className="absolute inset-0 overflow-visible"
          width={bounds.width}
          height={bounds.height}
          viewBox={`0 0 ${bounds.width} ${bounds.height}`}
        >
          <path
            className="iso-placeholder-outline"
            d={path}
            strokeWidth={1.5}
            strokeDasharray="6 5"
            strokeLinejoin="round"
          />
        </svg>

        <div
          className="iso-placeholder-label absolute"
          style={{
            left: center.x,
            top: center.y,
            transform: "translate(-50%, -100%)",
          }}
        >
          <div className="iso-placeholder-label-inner flex items-center gap-1.5 whitespace-nowrap px-3 py-[6px]">
            <Spinner className="iso-pill-text size-2.5" />
            <span dir={textDirection(loadingLabel)} className="iso-pill-text text-[8px] leading-none">{loadingLabel}</span>
          </div>
        </div>
      </div>
    );
  }

  // "Neutral" space: the default colour (#fff in the data). Rendered much more discreetly (muted fill
  // and outline, close to the onboarding placeholder) but with a solid stroke, so it reads as a real,
  // occupied space and not as a dashed ghost.
  const isNeutral = container.color.toLowerCase() === "#ffffff" || container.color.toLowerCase() === "#fff";
  // The neutral white of the data would vanish on a light background: replaced by the theme ink.
  const ink = isNeutral ? "var(--iso-outline-hot)" : container.color;
  const emphasized = selected || highlighted;
  // The solid outline hands over to the scrolling dashes: they, not a lower opacity, say the
  // footprint has not been dug yet. Both layers are already mounted, so the switch is a transition
  // and not a node replacement.
  const ghost = !!container.ghost && !emphasized;

  const dropDuration = container.dropDuration ?? 380;
  const drawing = !!container.justPlaced && container.dropStyle === "draw";

  // Focusable wrapper: the visual stays `pointer-events: none` (click/resize go through the IsoGrid
  // root hit-test), but the element is keyboard focusable and named for screen readers. Actionable
  // only if the host provided onActivate (otherwise decorative/read-only use).
  return (
    <div
      role={onActivate ? "button" : undefined}
      tabIndex={onActivate ? 0 : undefined}
      aria-label={onActivate ? container.ariaLabel : undefined}
      onKeyDown={
        onActivate
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onActivate();
              }
            }
          : undefined
      }
      className="absolute focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/70"
      style={{
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
        zIndex,
        pointerEvents: "none",
        // Dimming lives on the wrapper: it takes the diamond, its fill and the standing label at once,
        // where setting them one by one would fade them separately.
        opacity: container.dimmed ? ISO_DIM_OPACITY : undefined,
        // Not during the entrance: the keyframe already drives opacity, and a transition on top would
        // replay a fade the moment it hands control back.
        transition: container.justPlaced ? undefined : `opacity ${ISO_DIM_MS}ms ease${glide ? ", left 150ms ease-out, top 150ms ease-out" : ""}`,
        // `backwards`: without it the container is fully painted during its delay, then flashes when the
        // animation starts. In 'draw' style the wrapper does not move: the outline and the label play,
        // and a fade of the whole block on top would crush the stroke.
        ...(container.justPlaced && !drawing
          ? {
              animation: `iso-container-in ${dropDuration}ms cubic-bezier(0.22, 1, 0.36, 1) ${container.dropDelay ?? 0}ms backwards`,
              transformOrigin: "50% 50%",
            }
          : null),
        ...(drawing
          ? ({
              "--iso-container-draw-duration": `${dropDuration}ms`,
              "--iso-container-draw-delay": `${container.dropDelay ?? 0}ms`,
            } as CSSProperties)
          : null),
      }}
    >
    <svg
      className="absolute inset-0 pointer-events-none"
      style={{
        width: bounds.width,
        height: bounds.height,
        overflow: "visible",
      }}
      viewBox={`0 0 ${bounds.width} ${bounds.height}`}
    >
      <path
        className={drawing ? "iso-space-shape iso-space-draw" : "iso-space-shape"}
        d={path}
        // Normalises the diamond length to 1: the dash is set on the shape without JS measuring, so no
        // ref or effect, and the stroke stays correct whatever the container size.
        pathLength={drawing ? 1 : undefined}
        style={{
          stroke: ink,
          fill: isNeutral
            ? emphasized
              ? "rgb(var(--iso-glint) / 0.08)"
              : "rgb(var(--iso-glint) / 0.035)"
            : container.color + (highlighted ? "33" : "18"),
          strokeWidth: emphasized ? 2 : 1.5,
          strokeOpacity: ghost ? 0 : emphasized ? 1 : isNeutral ? 0.35 : 0.7,
        }}
      />
      <path
        className={ghost ? "iso-space-dash iso-space-dash-ghost" : "iso-space-dash"}
        data-on={highlighted || ghost ? "" : undefined}
        d={path}
        style={isNeutral ? undefined : { stroke: ink }}
        fill="none"
        strokeWidth={1.5}
        strokeOpacity={0.5}
        strokeDasharray="6 5"
        strokeLinejoin="round"
      />
      {container.label ? (
        <>
          <defs>
            {/* The bbox of an SVG <text> runs from ascent to descent, not from the top to the bottom of
                the ink: a ramp spread to 1 spends its last third in the empty space below the baseline
                and the fade stops reading. It ends at 0.72, at the bottom of the glyphs, not below. */}
            <linearGradient id={labelGradientId} gradientUnits="objectBoundingBox" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={ink} stopOpacity={1} />
              <stop offset="0.72" stopColor={ink} stopOpacity={0.2} />
            </linearGradient>
          </defs>
          <g
            className={drawing ? "iso-space-draw-label" : undefined}
            transform={`translate(${corners.left.x}, ${corners.left.y}) ${LABEL_STANDING_TRANSFORM}`}
          >
            <text
              className="iso-space-label"
              x={LABEL_OFFSET.along}
              y={-LABEL_OFFSET.above}
              fontSize={LABEL_FONT_SIZE}
              fontWeight={700}
              style={{ fill: `url(#${labelGradientId})`, fillOpacity: selected ? 1 : ghost ? 0.6 : 0.9 }}
            >
              {container.label}
            </text>
          </g>
        </>
      ) : null}
      {/* Always mounted: a React unmount cannot animate, and leaving the selection must be able to
          play the transition backwards. */}
      <g className="iso-space-handles" data-selected={selected && !container.readOnly ? "" : undefined}>
        <path
          className="iso-space-dash"
          d={path}
          fill="none"
          strokeWidth={1}
          strokeOpacity={0.3}
          strokeDasharray="4 3"
        />
        {HANDLES.map((handle, i) => {
          const { d, tip } = brackets[handle];
          const active = activeHandle === handle;
          const transformOrigin = `${tip.x}px ${tip.y}px`;
          return (
            <g
              key={handle}
              className="iso-resize-corner"
              style={{ transformOrigin, transitionDelay: `${i * 45}ms` }}
            >
              {/* Separate group for the hover scale: on the same node it would fight the entrance over
                  `transform`, and inherit its cascade delay. */}
              <g
                className="iso-resize-corner-hit"
                data-handle={handle}
                data-active={active ? "" : undefined}
                data-resizing={active && resizing ? "" : undefined}
                style={{ transformOrigin }}
              >
                <path
                  className="iso-resize-corner-glow"
                  d={d}
                  fill="none"
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  className="iso-resize-corner-arm"
                  d={d}
                  fill="none"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            </g>
          );
        })}
      </g>
    </svg>
    {container.cta && container.ctaExamples?.length ? (
      <CtaTicker center={{ x: bounds.width / 2, y: bounds.height / 2 }} label={container.cta} examples={container.ctaExamples} hot={hovered || selected} still={still} disabled={container.ctaDisabled} />
    ) : container.cta ? (
      <CenterPill center={{ x: bounds.width / 2, y: bounds.height / 2 }} label={container.cta} hot={hovered || selected} disabled={container.ctaDisabled} />
    ) : null}
    </div>
  );
});
