import { z } from "zod";

import {
  hexContrast,
  hexToOklch,
  hueDistance,
  normalizeHex,
  oklchToHex,
} from "./color.js";

export const THEME_GROUPS = [
  "backgrounds",
  "text",
  "borders",
  "brand",
  "status",
  "chat",
  "sidebar",
  "radius",
  "shadows",
] as const;
export type ThemeGroup = (typeof THEME_GROUPS)[number];

export type ThemeValueKind = "color" | "length" | "shadow";

export type ThemeVariable = {
  name: string;
  group: ThemeGroup;
  kind: ThemeValueKind;
};

const colors = (group: ThemeGroup, names: string[]): ThemeVariable[] =>
  names.map((name) => ({ name, group, kind: "color" }));

// Every variable an organization may set, by the name it has in packages/ui/src/theme.css or
// apps/ui/app/globals.css.
export const THEME_VARIABLES: readonly ThemeVariable[] = [
  ...colors("backgrounds", [
    "background",
    "card",
    "popover",
    "primary",
    "secondary",
    "muted",
    "accent",
    "frame",
  ]),
  ...colors("text", [
    "foreground",
    "card-foreground",
    "popover-foreground",
    "primary-foreground",
    "secondary-foreground",
    "muted-foreground",
    "accent-foreground",
  ]),
  ...colors("borders", ["border", "input", "ring"]),
  ...colors("brand", [
    "brand",
    "brand-text",
    "brand-tint",
    "brand-ink",
    "brand-chart",
  ]),
  ...colors("status", [
    "success",
    "warning",
    "info",
    "attention",
    "destructive",
    "destructive-foreground",
  ]),
  ...colors("chat", ["bubble", "bubble-ink"]),
  ...colors("sidebar", [
    "sidebar",
    "sidebar-foreground",
    "sidebar-primary",
    "sidebar-primary-foreground",
    "sidebar-accent",
    "sidebar-accent-foreground",
    "sidebar-border",
  ]),
  { name: "radius", group: "radius", kind: "length" },
  { name: "relief-solid", group: "shadows", kind: "shadow" },
  { name: "relief-subtle", group: "shadows", kind: "shadow" },
];

export type ThemeMode = "light" | "dark";
export type ThemeSide = Record<string, string>;

export const THEME_FONT_ROLES = ["text", "heading", "code"] as const;
export type ThemeFontRole = (typeof THEME_FONT_ROLES)[number];
// One file of a font, copied to Rerun's storage when the theme is saved: written by the server, never
// taken from what the agency sends.
export type ThemeFontFace = {
  url: string;
  weight: string;
  style: "normal" | "italic";
  unicodeRange?: string;
};
export type ThemeFont =
  | { source: "google"; family: string; faces?: ThemeFontFace[] }
  | {
      source: "file";
      family: string;
      fileName: string;
      faces?: ThemeFontFace[];
    };

// What an organization sets over the defaults: only the variables it changed.
export type OrganizationTheme = {
  light: ThemeSide;
  dark: ThemeSide;
  fonts: Partial<Record<ThemeFontRole, ThemeFont>>;
  css: string;
};

export const EMPTY_THEME: OrganizationTheme = {
  light: {},
  dark: {},
  fonts: {},
  css: "",
};

// The text written on a color, read against it.
const CONTRAST_PAIRS: { ink: string; on: string; least: number }[] = [
  { ink: "foreground", on: "background", least: 4.5 },
  { ink: "card-foreground", on: "card", least: 4.5 },
  { ink: "popover-foreground", on: "popover", least: 4.5 },
  { ink: "primary-foreground", on: "primary", least: 4.5 },
  { ink: "secondary-foreground", on: "secondary", least: 4.5 },
  { ink: "muted-foreground", on: "background", least: 3 },
  { ink: "accent-foreground", on: "accent", least: 4.5 },
  { ink: "brand-text", on: "background", least: 4.5 },
  { ink: "brand-ink", on: "brand", least: 4.5 },
  { ink: "bubble-ink", on: "bubble", least: 4.5 },
  { ink: "sidebar-foreground", on: "sidebar", least: 4.5 },
  { ink: "sidebar-primary-foreground", on: "sidebar-primary", least: 4.5 },
];

const STATUS_NAMES = ["success", "warning", "destructive", "attention", "info"];
// Colors that sit next to a status on screen, and are read as one when their hues meet.
const NEAR_A_STATUS = ["brand", "primary", "bubble", "sidebar-primary"];
const STATUS_CHROMA = 0.1;
const STATUS_REACH = 16;

export type ThemeWarning =
  | {
      kind: "contrast";
      variable: string;
      on: string;
      ratio: number;
      least: number;
    }
  | { kind: "status"; variable: string; status: string };

const OKLCH =
  /^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i;

// `#rrggbb` of an opaque color written as hex or oklch, null for anything else (alpha, a var()).
export function themeColorHex(value: string | undefined): string | null {
  if (!value) return null;
  const hex = normalizeHex(value);
  if (hex) return hex;
  const match = value.trim().match(OKLCH);
  if (!match || (match[4] && match[4] !== "1" && match[4] !== "100%"))
    return null;
  const l = match[1].endsWith("%")
    ? parseFloat(match[1]) / 100
    : parseFloat(match[1]);
  return oklchToHex({ l, c: parseFloat(match[2]), h: parseFloat(match[3]) });
}

// What the editor points out on one side of a theme, without changing any of it.
export function themeWarnings(side: Record<string, string>): ThemeWarning[] {
  const warnings: ThemeWarning[] = [];
  for (const { ink, on, least } of CONTRAST_PAIRS) {
    const inkHex = themeColorHex(side[ink]);
    const onHex = themeColorHex(side[on]);
    if (!inkHex || !onHex) continue;
    const ratio = hexContrast(inkHex, onHex);
    if (ratio < least)
      warnings.push({ kind: "contrast", variable: ink, on, ratio, least });
  }
  for (const variable of NEAR_A_STATUS) {
    const hex = themeColorHex(side[variable]);
    if (!hex) continue;
    const color = hexToOklch(hex);
    if (color.c < STATUS_CHROMA) continue;
    const status = STATUS_NAMES.find((name) => {
      const statusHex = themeColorHex(side[name]);
      if (!statusHex) return false;
      const statusColor = hexToOklch(statusHex);
      return (
        statusColor.c >= STATUS_CHROMA &&
        hueDistance(statusColor.h, color.h) <= STATUS_REACH
      );
    });
    if (status) warnings.push({ kind: "status", variable, status });
  }
  return warnings;
}

export const THEME_CSS_MAX_LENGTH = 50_000;
export const THEME_FONT_FILE_MAX_BYTES = 2 * 1024 * 1024;

// A value goes into a stylesheet served to every client of the organization: nothing in it may close
// the declaration, open a block or reach an address.
const SAFE_VALUE = /^[^;{}<>\\@"'`]*$/;
const NO_ADDRESS = (value: string) => !/url\s*\(|image\s*\(|expression\s*\(/i.test(value);
const COLOR =
  /^(#[0-9a-f]{3,8}|transparent|currentcolor|(oklch|oklab|rgba?|hsla?|lab|lch|hwb|color|color-mix|var)\(.*\))$/i;
const LENGTH = /^(0|\d*\.?\d+(rem|px|em))$/;
const SHADOW = /^[\w\s#().,%/-]+$/;

const VALUE_RULE: Record<ThemeValueKind, { pattern: RegExp; max: number }> = {
  color: { pattern: COLOR, max: 120 },
  length: { pattern: LENGTH, max: 16 },
  shadow: { pattern: SHADOW, max: 300 },
};

const KIND_OF = new Map(THEME_VARIABLES.map(({ name, kind }) => [name, kind]));

export function isThemeValue(name: string, value: string): boolean {
  const kind = KIND_OF.get(name);
  if (!kind) return false;
  const { pattern, max } = VALUE_RULE[kind];
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= max &&
    SAFE_VALUE.test(trimmed) &&
    NO_ADDRESS(trimmed) &&
    pattern.test(trimmed)
  );
}

const themeSideSchema = z
  .record(z.string(), z.string())
  .superRefine((side, ctx) => {
    for (const [name, value] of Object.entries(side))
      if (!isThemeValue(name, value))
        ctx.addIssue({
          code: "custom",
          path: [name],
          message: `Not a value for --${name}`,
        });
  });

const FONT_FAMILY = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,63}$/u;

export function isThemeFontFamily(family: string): boolean {
  return FONT_FAMILY.test(family);
}

const fontFamilySchema = z
  .string()
  .trim()
  .regex(FONT_FAMILY, "Letters, digits, spaces and dashes, 64 at most");

const fontFaceSchema = z.object({
  url: z.string().max(500),
  weight: z.string().regex(/^\d{3}( \d{3})?$/),
  style: z.enum(["normal", "italic"]),
  unicodeRange: z
    .string()
    .regex(/^[\sU+0-9A-Fa-f?,-]+$/)
    .max(2000)
    .optional(),
});

export const themeFontSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("google"),
    family: fontFamilySchema,
    faces: z.array(fontFaceSchema).max(40).optional(),
  }),
  z.object({
    source: z.literal("file"),
    family: fontFamilySchema,
    fileName: z.string().trim().min(1).max(200),
    faces: z.array(fontFaceSchema).max(1).optional(),
  }),
]);

export const organizationThemeSchema = z.object({
  light: themeSideSchema.default({}),
  dark: themeSideSchema.default({}),
  fonts: z
    .object({
      text: themeFontSchema.optional(),
      heading: themeFontSchema.optional(),
      code: themeFontSchema.optional(),
    })
    .default({}),
  css: z.string().max(THEME_CSS_MAX_LENGTH).default(""),
});

export function isEmptyTheme(theme: OrganizationTheme): boolean {
  return (
    Object.keys(theme.light).length === 0 &&
    Object.keys(theme.dark).length === 0 &&
    Object.keys(theme.fonts).length === 0 &&
    theme.css.trim() === ""
  );
}

// What a page needs of a theme without the theme itself: the address of its stylesheet changes with
// `version`, and `accent` is the brand color the surfaces outside the app paint with (an email, the
// coworker's wallpaper, the manifest).
export type BrandTheme = { version: string; accent: string | null };

export function brandThemeOf(theme: OrganizationTheme, version: string): BrandTheme {
  return { version, accent: themeColorHex(theme.light.brand) };
}
