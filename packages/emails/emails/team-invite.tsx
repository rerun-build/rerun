import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface TeamInviteProps {
  workspaceName: string;
  agentName: string;
  inviteUrl: string;
  /** Whether inviting someone still adds a trial day. */
  dayOnUs?: boolean;
  /** A capture of the workspace's board, signed by the sender. Without it the usual banner shows. */
  boardUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

export default function TeamInvite({
  workspaceName,
  agentName,
  inviteUrl,
  dayOnUs = false,
  boardUrl,
  appUrl,
  unsubscribeUrl,
  locale,
  brand,
}: TeamInviteProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout
      preview={t("teamInvite.preview", { workspaceName })}
      hero={{ scene: "team-invite", board: boardUrl }}
      appUrl={appUrl}
      unsubscribeUrl={unsubscribeUrl}
      locale={locale}
      brand={brand}
    >
      <Heading style={text.heading}>{t("teamInvite.heading", { workspaceName })}</Heading>
      <Text style={text.paragraph}>{t.rich("teamInvite.alone", { agentName, strong })}</Text>
      <Text style={text.paragraph}>{t("teamInvite.free")}</Text>
      <Section style={cta}>
        <Button brand={brand} href={inviteUrl}>{t("teamInvite.button")}</Button>
      </Section>
      <Text style={text.footnote}>{t("teamInvite.footnote")}</Text>
      {dayOnUs && <Text style={text.footnote}>{t("teamInvite.dayOnUs")}</Text>}
    </Layout>
  );
}

TeamInvite.PreviewProps = {
  workspaceName: "Acme",
  agentName: "Atlas",
  inviteUrl: "https://app.rerun.build/?members=1",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies TeamInviteProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};
