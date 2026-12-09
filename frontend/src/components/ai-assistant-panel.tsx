import type { ReactNode } from "react";
import { Send, Sparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";

const SUGGESTED_PROMPTS = [
  "Analyze my resume for this role",
  "Find skill gaps for my target role",
  "Draft a professional outreach message",
];

export function AiAssistantPanel({
  children,
  context,
  name,
}: {
  children: ReactNode;
  context: string;
  name: string;
}) {
  const firstName = name.trim().split(/\s+/)[0];

  return (
    <Dialog>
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
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
              >
                <span className="size-1.5 rounded-full bg-muted-foreground/60" />
                Chat unavailable
              </span>
            </div>
            <DialogDescription className="mt-1 truncate text-xs">
              Context: {context}
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="flex items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
              <Sparkles className="size-4" />
            </span>
            <div className="rounded-2xl rounded-tl-md border bg-muted/40 p-3.5 text-sm leading-relaxed">
              <p className="font-medium">
                {firstName ? `Hi ${firstName}! Welcome to CareerOS AI.` : "Welcome to CareerOS AI."}
              </p>
              <p className="mt-1 text-muted-foreground">
                General chat isn’t available yet, so messages can’t be sent or answered here.
                Existing resume and interview workflows have their own AI actions.
              </p>
            </div>
          </div>

          <div className="mt-6">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Suggested career prompts
            </p>
            <div className="flex flex-col items-start gap-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <span
                  key={prompt}
                  className="rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground"
                >
                  {prompt}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="shrink-0 border-t bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <p className="mb-2 text-xs text-muted-foreground">
            Chat is unavailable until a general assistant service is configured.
          </p>
          <div className="rounded-xl border bg-card p-2 shadow-sm">
            <Textarea
              aria-label="Message CareerOS AI"
              aria-describedby="ai-chat-unavailable"
              disabled
              rows={1}
              placeholder="Ask anything about your career..."
              className="min-h-10 resize-none border-0 px-2 py-2 text-sm shadow-none focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-70"
            />
            <div className="mt-1 flex items-center justify-between gap-3">
              <span id="ai-chat-unavailable" className="text-[11px] text-muted-foreground">
                Messaging isn’t connected.
              </span>
              <button
                type="button"
                aria-label="Send message"
                disabled
                className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground opacity-50"
              >
                <Send className="size-4" />
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
