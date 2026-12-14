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
];
