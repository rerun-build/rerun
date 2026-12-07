// "agent" preset: the only place mapping an agent status to a TileStyle. An agent is drawn as a buddy;
// the colours and effect flags tell its state, and the buddy derives its mood from them. Apps import it
// in their business adapter.

import type { CoworkerLook } from "@rerun/contracts";

import { brandIconToneFromUrl } from "../brand-icon";
import { ISO_HALO_COLOR } from "./iso";
import type { TileStyle } from "./types";

const CONNECTOR_COLOR = "#0f172a";
const CONNECTOR_DEPTH = 3;
const DARK_LOGO_FILTER = "brightness(0) invert(1)";

export type AgentStatus =
  | "idle"
  | "working"
  | "error"
  | "offline"
  | "waiting_human";

// The status written out in plain words, addressed to the user. Lives here with the colours it names: a
// tile only tells its state by its tint, and nobody guesses what amber means.
export const AGENT_STATUS_LABEL: Record<AgentStatus, string> = {
  idle: "Idle",
  working: "Working",
  error: "Error",
  offline: "Offline",
  waiting_human: "Waiting for you",
};

export const DISABLED_AGENT_LABEL = "Inactive";

// A switched-off agent has no status: it does not work, waits for nothing and is not in error. It is
// therefore read before anything else, as a grey padlocked block.
export function disabledAgentTileStyle(label: string): TileStyle {
  return {
    color: "var(--iso-tile-muted)",
    glow: "transparent",
    opacity: 0.6,
    label,
    badge: "lock",
    stripes: true,
    buddy: { mood: "asleep" },
    status: { label: DISABLED_AGENT_LABEL, labelKey: "disabled", tone: "neutral" },
  };
}

// `attentionCount` = what awaits a human answer on this agent (see the "To handle" tab). A caller that
// does not know it (scripted scenes, template previews) leaves the pictogram alone rather than
// announcing a zero.
export function agentTileStyle(
  status: AgentStatus,
  label: string,
  attentionCount = 0,
): TileStyle {
  switch (status) {
    case "working":
      return {
        color: "#f59e0b",
        glow: "rgba(245, 158, 11, 0.6)",
        opacity: 1,
        label,
        shimmer: true,
        stripes: "hover",
        buddy: true,
        status: {
          label: AGENT_STATUS_LABEL.working,
          labelKey: "working",
          tone: "orange",
          pinned: { label: AGENT_STATUS_LABEL.working, labelKey: "working", spinner: true },
        },
      };
    case "error":
      return {
        color: "#ef4444",
        glow: "rgba(239, 68, 68, 0.6)",
        opacity: 1,
        label,
        errorPulse: true,
        stripes: "hover",
        buddy: true,
        status: {
          label: AGENT_STATUS_LABEL.error,
          labelKey: "error",
          tone: "red",
          pinned: {
            icon: "warning",
            count: attentionCount > 0 ? attentionCount : undefined,
          },
        },
      };
    case "offline":
      return {
        color: "var(--iso-tile-muted)",
        glow: "transparent",
        opacity: 0.8,
        label,
        stripes: "hover",
        buddy: { mood: "asleep" },
        status: { label: AGENT_STATUS_LABEL.offline, labelKey: "offline", tone: "neutral" },
      };
    case "waiting_human":
      return {
        color: "#06b6d4",
        glow: "rgba(6, 182, 212, 0.5)",
        opacity: 1,
        label,
        pingRings: true,
        badge: "hand",
        stripes: "hover",
        buddy: true,
        status: {
          label: AGENT_STATUS_LABEL.waiting_human,
          labelKey: "waiting_human",
          tone: "cyan",
          pinned:
            attentionCount > 0
              ? { icon: "hand", count: attentionCount }
              : undefined,
        },
      };
    // An idle agent signals nothing: it takes the theme's neutral rather than a colour, "chrome" off-white on
    // a light background and anthracite on a dark one. Its face may be light, so its ink follows the theme
    // too, and its highlight halo is set apart: the `glow` is only a light in dark, in light it is a contact
    // shadow.
    case "idle":
    default:
      return {
        color: "var(--iso-tile-idle)",
        glow: "var(--iso-tile-idle-glow)",
        haloColor: ISO_HALO_COLOR,
        ink: "theme",
        sheen: true,
        opacity: 1,
        label,
        stripes: "hover",
        buddy: true,
      };
  }
}

// "connector" preset: a 1×1 tile, low and dark, carrying only a logo. It reads as plumbing around the
// agents, hence no label and no glow: the board's colour is reserved for statuses. To be placed with
// `span: 1`.
export function connectorTileStyle(icon: string | null | undefined): TileStyle {
  if (icon == null) return { color: CONNECTOR_COLOR, depth: CONNECTOR_DEPTH };
  return {
    color: CONNECTOR_COLOR,
    depth: CONNECTOR_DEPTH,
    image: icon,
    // An icon its author drew for a light background would vanish on the tile: it is turned into a white
    // silhouette rather than left as a black blob on black.
    imageFilter:
      brandIconToneFromUrl(icon) === "dark" ? DARK_LOGO_FILTER : undefined,
  };
}

// Spaces no longer have a coloured identity: they are all rendered white/neutral (subtle rendering handled
// by ContainerBlock, which recognises `#ffffff`). A single constant, no palette nor cycle.
export const SPACE_COLOR = "#ffffff";

// The preset draws the buddy and its mood; the coworker's chosen look rides on top of it.
export function wearLook(
  style: TileStyle,
  look: CoworkerLook | null | undefined,
): TileStyle {
  if (!look || !style.buddy) return style;
  return {
    ...style,
    buddy: { ...(style.buddy === true ? {} : style.buddy), ...look },
  };
}
