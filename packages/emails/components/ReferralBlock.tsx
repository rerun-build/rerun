import * as React from "react";
import { Link, Text } from "@react-email/components";
import { Panel } from "./Panel";
import type { EmailTranslator } from "../i18n";
import { text, theme } from "../theme";

export interface ReferralBlockProps {
  /** The person's own `/i/<code>` link. */
  link: string;
  /** How many free months referring can earn at most. */
  cap: number;
  t: EmailTranslator;
}

/** A referral link and its rule in one sentence, framed so it can be copied. */
export function ReferralBlock({ link, cap, t }: ReferralBlockProps) {
  return (
    <Panel>
      <Text style={{ ...text.paragraph, margin: "0 0 8px" }}>{t("referral.rule", { cap })}</Text>
      <Text style={text.mono}>
        <Link href={link} style={linkStyle}>
          {link}
        </Link>
      </Text>
    </Panel>
  );
}

const linkStyle: React.CSSProperties = {
  color: theme.text.strong,
  textDecoration: "underline",
};
