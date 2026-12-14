import * as React from "react";
import { Heading, Link, Section, Text } from "@react-email/components";
import { Layout } from "../components/Layout";
import { Button } from "../components/Button";
import { strong } from "../components/rich";
import type { Brand } from "@rerun/contracts";
import { emailTranslator, type EmailLocale } from "../i18n";
import { text, theme } from "../theme";

export type OnboardingResumeStep = "industry" | "team" | "view" | "engine";

export interface OnboardingResumeProps {
  firstName: string | null;
  /** The step they stopped at. Absent, the email says nothing of where. */
  step?: OnboardingResumeStep;
  resumeUrl: string;
  /** The Academy video on building a first coworker. Absent, the line is left out. */
  videoUrl?: string;
  appUrl: string;
  unsubscribeUrl?: string;
  locale?: EmailLocale;
  brand?: Brand;
}

// Every answer of the sign-up is kept as it is given, so the email names the step they stopped at and
// sends them back to it.
export default function OnboardingResume({ firstName, step, resumeUrl, videoUrl, appUrl, unsubscribeUrl, locale, brand }: OnboardingResumeProps) {
  const t = emailTranslator(locale, brand?.name);
  return (
    <Layout preview={t("onboardingResume.preview")} hero={{ scene: "onboarding-resume" }} appUrl={appUrl} unsubscribeUrl={unsubscribeUrl} locale={locale} brand={brand}>
      <Heading style={text.heading}>{firstName ? t("onboardingResume.headingNamed", { firstName }) : t("onboardingResume.heading")}</Heading>
      <Text style={text.paragraph}>
        {step ? t.rich("onboardingResume.stoppedAt", { step: t(`onboardingResume.steps.${step}`), strong }) : t("onboardingResume.leftEarly")}
      </Text>
      <Text style={text.paragraph}>{t("onboardingResume.whyItMatters")}</Text>
      <Section style={cta}>
        <Button brand={brand} href={resumeUrl}>{t("onboardingResume.button")}</Button>
      </Section>
      {videoUrl && (
        <Text style={text.footnote}>
          {t.rich("onboardingResume.video", {
            video: (chunks) => (
              <Link href={videoUrl} style={link}>
                {chunks}
              </Link>
            ),
          })}
        </Text>
      )}
    </Layout>
  );
}

OnboardingResume.PreviewProps = {
  firstName: "Clément",
  step: "team",
  resumeUrl: "https://app.rerun.build",
  videoUrl: "https://www.youtube.com/watch?v=4xhNC4LXwNw",
  appUrl: "https://app.rerun.build",
  unsubscribeUrl: "https://app.rerun.build/unsubscribe",
} satisfies OnboardingResumeProps;

const cta: React.CSSProperties = {
  margin: "24px 0",
};

const link: React.CSSProperties = {
  color: theme.text.muted,
  textDecoration: "underline",
};
