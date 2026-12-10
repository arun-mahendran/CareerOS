import { useServerFn } from "@tanstack/react-start";
import { AiAssistantPanelBody } from "@/components/ai-assistant-panel-body";
import type { AiAssistantPanelProps } from "@/components/ai-assistant-panel-body";
import { assistantStatus, sendAssistantMessage } from "@/lib/ai/assistant.functions";

type Props = Pick<AiAssistantPanelProps, "children" | "context" | "name">;

export function HostedAiAssistantPanel(props: Props) {
  const hostedStatus = useServerFn(assistantStatus);
  const hostedChat = useServerFn(sendAssistantMessage);

  return <AiAssistantPanelBody {...props} hostedStatus={hostedStatus} hostedChat={hostedChat} />;
}
