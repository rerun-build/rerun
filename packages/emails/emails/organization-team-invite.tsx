import * as React from "react";
import { Heading, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text } from "../theme";

export interface OrganizationTeamInviteProps {
  organizationName: string;
  /** Who sent it, by name or by address. Without it the organization itself invites. */
  inviterName?: string;
  inviteUrl: string;
  appUrl: string;
  locale?: EmailLocale;
  brand?: Brand;
}

/** To someone invited to the team of an organization: the people who run its clients' workspaces. */
export default function OrganizationTeamInvite({
  organizationName,
  inviterName,
  inviteUrl,
  appUrl,
  locale,
  brand,
}: OrganizationTeamInviteProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout
      preview={organizationTeamInviteSubject({ organizationName, inviterName, locale, brand })}
      hero={{ scene: "team-invite" }}
      appUrl={appUrl}
      locale={locale}
      brand={brand}
    >
      <Heading style={text.heading}>{t("organizationTeamInvite.heading", { organization: organizationName })}</Heading>
      <Text style={text.paragraph}>
        {inviterName
          ? t.rich("organizationTeamInvite.body", { inviter: inviterName, organization: organizationName, strong })
          : t.rich("organizationTeamInvite.bodyUnnamed", { organization: organizationName, strong })}
      </Text>
      <Text style={text.paragraph}>{t("organizationTeamInvite.private")}</Text>
      <Section style={cta}>
        <Button brand={brand} href={inviteUrl}>{t("organizationTeamInvite.button", { organization: organizationName })}</Button>
      </Section>
    </Layout>
  );
}

export function organizationTeamInviteSubject({ organizationName, inviterName, locale, brand }: Pick<OrganizationTeamInviteProps, "organizationName" | "inviterName" | "locale" | "brand">): string {
  const t = emailTranslator(locale, brand?.name);
  return inviterName
    ? t("subjects.organizationTeamInvite", { inviter: inviterName, organization: organizationName })
    : t("subjects.organizationTeamInviteUnnamed", { organization: organizationName });
}

OrganizationTeamInvite.PreviewProps = {
  organizationName: "Studio Nova",
  inviterName: "Lea Martin",
  inviteUrl: "https://app.rerun.build/organization/invite/preview",
  appUrl: "https://app.rerun.build",
} satisfies OrganizationTeamInviteProps;

const cta: React.CSSProperties = {
  margin: "24px 0 0",
};
