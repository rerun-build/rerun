import AgencyWhiteLabel from "../../emails/agency-white-label";
import ReferralInvite from "../../emails/referral-invite";
import SwitchToYearly from "../../emails/switch-to-yearly";
import TrustpilotInvite from "../../emails/trustpilot-invite";
import UsageDrop from "../../emails/usage-drop";
import UsageReview from "../../emails/usage-review";
import { type EmailPreview, APP_URL, BILLING_URL } from "./shared";

// The paying customers: the yearly price, a referral, a review of what the coworkers did.
export const CUSTOMER_PREVIEWS: EmailPreview[] = [
  {
    id: "switch-to-yearly/named",
    group: "Switch to yearly",
    label: "A month into a monthly plan",
    element: <SwitchToYearly firstName="Ada" percent={20} activeDays={21} billingUrl={BILLING_URL} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "referral-invite/named",
    group: "Refer a friend",
    label: "Three weeks into paying",
    element: <ReferralInvite firstName="Ada" link={`${APP_URL}/i/ada`} cap={12} referralsUrl={`${APP_URL}/?billing=referrals`} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "usage-review/linkedin",
    group: "Quarterly review",
    label: "Three months, LinkedIn Pro put forward",
    element: (
      <UsageReview
        firstName="Ada"
        months={3}
        runs={412}
        coworkers={4}
        highlight={{ kind: "linkedin", price: "$9.00", perYear: false }}
        actionUrl={`${APP_URL}/?app=linkedin`}
        referral={{ link: `${APP_URL}/i/ada`, cap: 12 }}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "usage-review/storage-lifetime",
    group: "Quarterly review",
    label: "A year, disk filling up, no referral",
    element: (
      <UsageReview
        firstName={null}
        months={12}
        runs={3150}
        coworkers={9}
        highlight={{ kind: "storage", percent: 78, gb: 50, price: "$10.00", perYear: false }}
        actionUrl={`${APP_URL}/?billing=storage`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "usage-drop/runs-and-idea",
    group: "Usage drop",
    label: "Runs this month and a coworker to try",
    element: (
      <UsageDrop
        firstName="Ada"
        runs={86}
        idea={{ title: "Compile a daily news digest and send it via Gmail", line: "Ranks and summarises your sources every morning and drops the digest in your inbox", url: `${APP_URL}/?template=daily-news-digest-gmail` }}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  ...(["intro", "followup", "cancelled"] as const).map((variant) => ({
    id: `agency-white-label/${variant}`,
    group: "Agencies",
    label: { intro: "A week after signing up", followup: "A week later, no organization started", cancelled: "Three days after asking to cancel" }[variant],
    element: (
      <AgencyWhiteLabel
        variant={variant}
        firstName="Ada"
        videoUrl={variant === "followup" ? "https://www.youtube.com/watch?v=bbfZGcX_78s" : "https://www.youtube.com/watch?v=7ej7y-Ah6h8"}
        whiteLabelUrl="https://rerun.build/white-label"
        callUrl="https://cal.com/rerun/agences"
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  })),
  {
    id: "trustpilot-invite/named",
    group: "Trustpilot",
    label: "Every customer, at the same point of their plan",
    element: <TrustpilotInvite firstName="Ada" reviewUrl="https://www.trustpilot.com/evaluate/rerun.build" appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
];
