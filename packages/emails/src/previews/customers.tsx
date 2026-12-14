import ReferralInvite from "../../emails/referral-invite";
import SwitchToYearly from "../../emails/switch-to-yearly";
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
];
