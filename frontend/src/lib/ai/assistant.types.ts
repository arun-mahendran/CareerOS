export type AssistantMessage = {
  role: "user" | "assistant";
  content: string;
};

export type AssistantStatus = {
  configured: boolean;
  missing_env: string | null;
};

export type AssistantReply =
  | { ok: true; answer: string }
  | { ok: false; error: string };
