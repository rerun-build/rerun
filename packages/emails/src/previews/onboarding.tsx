import AgentIdle from "../../emails/agent-idle";
import AgentRecommendations from "../../emails/agent-recommendations";
import AutomateAgent from "../../emails/automate-agent";
import ConnectAi from "../../emails/connect-ai";
import ConnectTool from "../../emails/connect-tool";
import MoreTime from "../../emails/more-time";
import CardAbandoned from "../../emails/card-abandoned";
import OnboardingResume from "../../emails/onboarding-resume";
import TeamInvite from "../../emails/team-invite";
import { type EmailPreview, APP_URL, RECOMMENDED, RECOMMENDED_NO_IMAGE } from "./shared";

// Getting a workspace going: picking up the onboarding, coworkers to add, an idle coworker, the team.
export const ONBOARDING_PREVIEWS: EmailPreview[] = [
  {
    id: "connect-ai",
    group: "Trial calendar",
    label: "Plug in your AI",
    element: <ConnectAi agentName="Atlas" connectUrl={`${APP_URL}/?panel=ai_providers`} dayOnUs appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "onboarding-resume/named",
    group: "Onboarding resume",
    label: "Name known",
    element: (
      <OnboardingResume
        firstName="Clément"
        step="team"
        resumeUrl={APP_URL}
        videoUrl="https://www.youtube.com/watch?v=4xhNC4LXwNw"
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "onboarding-resume/anonymous",
    group: "Onboarding resume",
    label: "No name",
    element: (
      <OnboardingResume
        firstName={null}
        resumeUrl={APP_URL}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "agent-recommendations/three",
    group: "Coworker recommendations",
    label: "Three picks",
    element: (
      <AgentRecommendations
        companyName="Acme"
        websiteDomain="acme.com"
        templates={RECOMMENDED}
        browseUrl={APP_URL}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "agent-recommendations/two",
    group: "Coworker recommendations",
    label: "Two picks, no site",
    element: (
      <AgentRecommendations
        companyName={null}
        websiteDomain={null}
        templates={RECOMMENDED.slice(0, 2)}
        browseUrl={APP_URL}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "agent-recommendations/no-card",
    group: "Coworker recommendations",
    label: "No captured card",
    element: (
      <AgentRecommendations
        companyName="Acme"
        websiteDomain="acme.com"
        templates={RECOMMENDED_NO_IMAGE}
        browseUrl={APP_URL}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "agent-idle/default",
    group: "Coworker idle",
    label: "Never ran",
    element: (
      <AgentIdle
        agentName="Atlas"
        createdLabel="3 hours ago"
        agentUrl={`${APP_URL}/?agent=8f2b`}
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "team-invite/default",
    group: "Team invite",
    label: "Day 4: the team",
    element: (
      <TeamInvite
        workspaceName="Acme"
        agentName="Atlas"
        inviteUrl={`${APP_URL}/?members=1`}
        dayOnUs
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "connect-tool/named",
    group: "Connect tool",
    label: "Day 4: the tool they ticked",
    element: (
      <ConnectTool
        agentName="Atlas"
        toolName="Gmail"
        connectUrl={`${APP_URL}/?panel=vault`}
        videoUrl="https://www.youtube.com/watch?v=QjsCTyKBfSk"
        dayOnUs
        appUrl={APP_URL}
        unsubscribeUrl={`${APP_URL}/unsubscribe`}
      />
    ),
  },
  {
    id: "connect-tool/unnamed",
    group: "Connect tool",
    label: "Day 4: no tool ticked",
    element: <ConnectTool agentName="Atlas" connectUrl={`${APP_URL}/?panel=vault`} dayOnUs={false} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "automate-agent",
    group: "Automate coworker",
    label: "Day 4: a task that runs on its own",
    element: <AutomateAgent agentName="Atlas" scheduleUrl={`${APP_URL}/?agent=8f2b&tab=scheduled`} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "more-time",
    group: "More time",
    label: "Last day: three more days",
    element: <MoreTime agentName="Atlas" days={3} claimUrl={`${APP_URL}/go/token`} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "more-time/light",
    group: "More time",
    label: "Last day: three more days, to someone who has not seen enough yet",
    element: <MoreTime light agentName="Atlas" days={3} claimUrl={`${APP_URL}/go/token`} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "card-abandoned/reminder",
    group: "Before the trial",
    label: "An hour after the card screen",
    element: <CardAbandoned variant="reminder" firstName="Ada" actionUrl={APP_URL} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
  {
    id: "card-abandoned/cardless",
    group: "Before the trial",
    label: "A day after the card screen, without a card",
    element: <CardAbandoned variant="cardless" firstName={null} actionUrl={`${APP_URL}/go/token`} appUrl={APP_URL} unsubscribeUrl={`${APP_URL}/unsubscribe`} />,
  },
];
