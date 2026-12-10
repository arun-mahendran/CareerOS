import { lazy, Suspense, type ReactNode } from "react";
import { AiAssistantPanelBody } from "@/components/ai-assistant-panel-body";
import type { AiAssistantPanelProps } from "@/components/ai-assistant-panel-body";
import { USE_API } from "@/services/backend";

type Props = {
  children: ReactNode;
  context: string;
  name: string;
};

const HostedAiAssistantPanel = lazy(() =>
  import("@/components/hosted-ai-assistant-panel").then((module) => ({
    default: module.HostedAiAssistantPanel,
  })),
);

export function AiAssistantPanel(props: Props) {
  if (USE_API) {
    const bodyProps: AiAssistantPanelProps = {
      ...props,
      hostedStatus: null,
      hostedChat: null,
    };
    return <AiAssistantPanelBody {...bodyProps} />;
  }

  return (
    <Suspense fallback={props.children}>
      <HostedAiAssistantPanel {...props} />
    </Suspense>
  );
}
