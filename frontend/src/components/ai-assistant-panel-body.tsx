import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, LoaderCircle, Send, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { AssistantMessage, AssistantReply, AssistantStatus } from "@/lib/ai/assistant.types";
import { ApiError } from "@/services/api";
import { ai, USE_API } from "@/services/backend";

const SUGGESTED_PROMPTS = [
  "How can I tailor my resume to a role?",
  "What skills should I build for frontend roles?",
  "How should I prepare for an interview?",
];

function recentConversation(messages: AssistantMessage[]) {
  const recent = messages.slice(-12);
  return recent[0]?.role === "assistant" ? recent.slice(1) : recent;
}

function errorText(error: unknown) {
  if (error instanceof ApiError && Array.isArray(error.details)) {
    const fields = error.details.flatMap((detail) => {
      if (!detail || typeof detail !== "object") return [];
      const { field, message } = detail as { field?: unknown; message?: unknown };
      return typeof field === "string" && typeof message === "string"
        ? [`${field}: ${message}`]
        : [];
    });
    if (fields.length) return `${error.message} (${fields.join("; ")})`;
  }
  return error instanceof Error ? error.message : "CareerOS AI couldn't respond. Please try again.";
}

export type AiAssistantPanelProps = {
  children: ReactNode;
  context: string;
  name: string;
  hostedStatus: (() => Promise<AssistantStatus>) | null;
  hostedChat:
    ((input: { data: { messages: AssistantMessage[] } }) => Promise<AssistantReply>) | null;
};

export function AiAssistantPanelBody({
  children,
  context,
  name,
  hostedStatus,
  hostedChat,
}: AiAssistantPanelProps) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [failedConversation, setFailedConversation] = useState<AssistantMessage[] | null>(null);
  const requestInFlightRef = useRef(false);
  const firstName = name.trim().split(/\s+/)[0];
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const endOfMessagesRef = useRef<HTMLDivElement>(null);
  const statusQuery = useQuery({
    queryKey: ["ai", "assistant", "status", USE_API],
    queryFn: () => {
      if (USE_API) return ai.assistantStatus();
      if (!hostedStatus) throw new Error("Hosted CareerOS AI is unavailable.");
      return hostedStatus();
    },
    enabled: open,
    staleTime: 30_000,
    retry: false,
  });
  const configured = statusQuery.data?.configured === true;
  const canSend = configured && !sending;
  const availability = statusQuery.isPending
    ? "Checking"
    : statusQuery.isError
      ? "Status unknown"
      : configured
        ? "Configured"
        : "Not configured";

  useEffect(() => {
    if (open) endOfMessagesRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [chatError, messages, open, sending, statusQuery.data]);

  async function submitConversation(conversation: AssistantMessage[]) {
    if (requestInFlightRef.current) return;
    requestInFlightRef.current = true;
    setSending(true);
    setChatError(null);
    setFailedConversation(null);
    try {
      let result: AssistantReply;
      if (USE_API) {
        result = await ai.assistantChat(conversation);
      } else if (hostedChat) {
        result = await hostedChat({ data: { messages: conversation } });
      } else {
        throw new Error("Hosted CareerOS AI is unavailable.");
      }
      if (!result.ok) throw new Error(result.error);
      if (!result.answer.trim()) throw new Error("CareerOS AI returned an empty response.");
      setMessages((current) => [...current, { role: "assistant", content: result.answer }]);
    } catch (error) {
      setFailedConversation(conversation);
      setChatError(errorText(error));
    } finally {
      requestInFlightRef.current = false;
      setSending(false);
    }
  }

  function sendMessage(content: string) {
    const trimmed = content.trim();
    if (!trimmed || !canSend || requestInFlightRef.current) return;
    const conversation = recentConversation([...messages, { role: "user", content: trimmed }]);
    setMessages((current) => [...current, { role: "user", content: trimmed }]);
    setInput("");
    void submitConversation(conversation);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    sendMessage(input);
  }

  function selectPrompt(prompt: string) {
    sendMessage(prompt);
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        overlayClassName="bg-black/30 md:bg-transparent"
        className="fixed inset-y-0 right-0 left-0 top-0 z-[60] flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-x-0 border-y-0 bg-background p-0 shadow-2xl duration-300 data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right motion-reduce:animate-none md:left-auto md:w-[400px] md:border-l md:border-r-0 md:rounded-l-2xl md:rounded-r-none"
      >
        <DialogHeader className="shrink-0 flex-row items-center gap-3 space-y-0 border-b px-5 py-4 pr-14 text-left">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <DialogTitle className="text-base">CareerOS AI</DialogTitle>
              <span
                role="status"
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  configured ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    configured ? "bg-success" : "bg-muted-foreground/60"
                  }`}
                />
                {availability}
              </span>
            </div>
            <DialogDescription className="mt-1 truncate text-xs">
              Context: {context}
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {statusQuery.isPending && (
            <p role="status" className="mb-4 text-xs text-muted-foreground">
              Checking AI service configuration…
            </p>
          )}
          {statusQuery.isError && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm"
            >
              <p>Couldn’t check whether CareerOS AI is configured.</p>
              <button
                type="button"
                className="mt-2 text-xs font-medium text-primary underline"
                onClick={() => void statusQuery.refetch()}
              >
                Retry
              </button>
            </div>
          )}
          {statusQuery.data && !configured && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-warning/30 bg-warning/5 p-3 text-sm"
            >
              CareerOS AI chat isn’t configured. Set{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                {statusQuery.data.missing_env}
              </code>{" "}
              on the server to enable messages.
            </div>
          )}

          <div className="flex items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="size-4" />
            </span>
            <div className="rounded-2xl rounded-tl-md border bg-muted/40 p-3.5 text-sm leading-relaxed">
              <p className="font-medium">
                {firstName ? `Hi ${firstName}! Welcome to CareerOS AI.` : "Welcome to CareerOS AI."}
              </p>
              <p className="mt-1 text-muted-foreground">
                Ask about careers, resumes, job searching, skills, or interviews. I only know the
                details you share in this conversation.
              </p>
            </div>
          </div>

          {messages.length === 0 && (
            <div className="mt-6">
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                Suggested career prompts
              </p>
              <div className="flex flex-col items-start gap-2">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={!canSend}
                    onClick={() => selectPrompt(prompt)}
                    className="rounded-full border bg-card px-3 py-1.5 text-left text-xs transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.length > 0 && (
            <div
              role="log"
              aria-label="CareerOS AI conversation"
              aria-live="polite"
              className="mt-6 space-y-4"
            >
              {messages.map((message, index) => (
                <div
                  key={`${message.role}-${index}`}
                  className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    message.role === "user"
                      ? "ml-auto rounded-br-sm bg-primary text-primary-foreground"
                      : "rounded-tl-sm border bg-muted/40"
                  }`}
                >
                  {message.content}
                </div>
              ))}
              {sending && (
                <div
                  role="status"
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <LoaderCircle className="size-4 animate-spin" />
                  CareerOS AI is responding…
                </div>
              )}
              {chatError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm"
                >
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                  <div>
                    <p>{chatError}</p>
                    {failedConversation && configured && (
                      <button
                        type="button"
                        disabled={!canSend}
                        className="mt-2 text-xs font-medium text-primary underline"
                        onClick={() => void submitConversation(failedConversation)}
                      >
                        Retry message
                      </button>
                    )}
                  </div>
                </div>
              )}
              <div ref={endOfMessagesRef} />
            </div>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="shrink-0 border-t bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <div className="rounded-xl border bg-card p-2 shadow-sm">
            <Textarea
              ref={composerRef}
              aria-label="Message CareerOS AI"
              aria-describedby="ai-chat-status"
              disabled={!canSend}
              maxLength={2000}
              rows={1}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={
                configured
                  ? "Ask anything about your career..."
                  : "Chat unavailable until the service is configured"
              }
              className="min-h-10 max-h-32 resize-y border-0 px-2 py-2 text-sm shadow-none focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-70"
            />
            <div className="mt-1 flex items-center justify-between gap-3">
              <span id="ai-chat-status" className="text-[11px] text-muted-foreground">
                {configured
                  ? "Only details in this conversation are shared."
                  : "Messaging is unavailable until configured."}
              </span>
              <button
                type="submit"
                aria-label="Send message"
                disabled={!canSend || !input.trim()}
                className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
              </button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
