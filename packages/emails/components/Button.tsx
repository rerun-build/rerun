import * as React from "react";
import { Button as REButton } from "@react-email/components";
import { hexContrast, type Brand } from "@rerun/contracts";
import { theme } from "../theme";

export interface ButtonProps {
  href: string;
  // An organization whose theme sets a brand color sends its buttons in it.
  brand?: Brand;
  children: React.ReactNode;
}

const WHITE = "#ffffff";
const INK_MIN_CONTRAST = 4.5;

// Everyone without a theme keeps the white button.
function accentStyle(accent: string | null | undefined): React.CSSProperties {
  if (!accent) return button;
  const ink = hexContrast(accent, WHITE) >= INK_MIN_CONTRAST ? WHITE : theme.surface.page;
  return { ...button, backgroundColor: accent, color: ink, boxShadow: "0 2px 6px rgba(0, 0, 0, 0.55)" };
}

export function Button({ href, brand, children }: ButtonProps) {
  return (
    <REButton href={href} style={accentStyle(brand?.theme?.accent)}>
      {children}
    </REButton>
  );
}

// The design system's relief, flattened to the one shadow layer that survives: light from
// above on the top edge, a drop below. Outlook desktop drops box-shadow entirely and renders
// the flat white button, which is the same button one step down.
const button: React.CSSProperties = {
  backgroundColor: theme.text.strong,
  borderRadius: "10px",
  boxShadow: "0 1px 0 #ffffff, 0 2px 6px rgba(0, 0, 0, 0.55)",
  color: theme.surface.page,
  display: "inline-block",
  fontSize: "14px",
  fontWeight: 500,
  letterSpacing: "-0.01em",
  padding: "12px 22px",
  textDecoration: "none",
};
