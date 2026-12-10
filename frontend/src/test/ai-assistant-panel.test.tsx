import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiAssistantPanel } from "@/components/ai-assistant-panel";
import { ApiError } from "@/services/api";

const { assistantStatusMock, assistantChatMock, hostedPanelModuleMock } = vi.hoisted(() => ({
  assistantStatusMock: vi.fn(),
  assistantChatMock: vi.fn(),
  hostedPanelModuleMock: vi.fn(),
}));

vi.mock("@/services/backend", () => ({
  USE_API: true,
  ai: {
    assistantStatus: assistantStatusMock,
    assistantChat: assistantChatMock,
  },
}));

vi.mock("@/lib/ai/assistant.functions", () => ({
  assistantStatus: vi.fn(),
  sendAssistantMessage: vi.fn(),
}));

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (serverFunction: unknown) => serverFunction,
}));

vi.mock("@/components/hosted-ai-assistant-panel", () => {
  hostedPanelModuleMock();
  return { HostedAiAssistantPanel: () => null };
});

beforeEach(() => {
  assistantStatusMock.mockReset();
  assistantChatMock.mockReset();
});

afterEach(cleanup);

function renderPanel() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AiAssistantPanel context="Overview" name="Arun">
        <button type="button" aria-label="Open CareerOS AI assistant">
          Ask AI
        </button>
      </AiAssistantPanel>
    </QueryClientProvider>,
  );
}

describe("AI assistant panel", () => {
  it("does not load hosted server functions when using the FastAPI backend", () => {
    renderPanel();

    expect(hostedPanelModuleMock).not.toHaveBeenCalled();
  });

  it("reports missing provider configuration and closes with Escape, restoring trigger focus", async () => {
    assistantStatusMock.mockResolvedValue({
      configured: false,
      missing_env: "GEMINI_API_KEY",
    });
    renderPanel();

    const trigger = screen.getByRole("button", { name: "Open CareerOS AI assistant" });
    fireEvent.click(trigger);

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Context: Overview")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("GEMINI_API_KEY");
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
    expect(assistantChatMock).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("sends a user message and displays the provider response", async () => {
    assistantStatusMock.mockResolvedValue({ configured: true, missing_env: null });
    assistantChatMock.mockResolvedValue({
      ok: true,
      answer: "Choose a project that demonstrates the skills in the job description.",
    });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Open CareerOS AI assistant" }));
    const composer = await screen.findByRole("textbox", { name: "Message CareerOS AI" });
    await waitFor(() => expect(composer).toBeEnabled());
    fireEvent.change(composer, { target: { value: "What project should I build?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(
      await screen.findByText("Choose a project that demonstrates the skills in the job description."),
    ).toBeInTheDocument();
    expect(assistantChatMock).toHaveBeenCalledWith([
      { role: "user", content: "What project should I build?" },
    ]);
  });

  it("sends a suggested prompt using the same chat path as typed input", async () => {
    assistantStatusMock.mockResolvedValue({ configured: true, missing_env: null });
    assistantChatMock.mockResolvedValue({ ok: true, answer: "Start with the role requirements." });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Open CareerOS AI assistant" }));
    const prompt = await screen.findByRole("button", { name: "How can I tailor my resume to a role?" });
    await waitFor(() => expect(prompt).toBeEnabled());
    fireEvent.click(prompt);

    expect(await screen.findByText("Start with the role requirements.")).toBeInTheDocument();
    expect(assistantChatMock).toHaveBeenCalledTimes(1);
    expect(assistantChatMock).toHaveBeenCalledWith([
      { role: "user", content: "How can I tailor my resume to a role?" },
    ]);
  });

  it("shows safe backend validation details instead of hiding them in a generic error", async () => {
    assistantStatusMock.mockResolvedValue({ configured: true, missing_env: null });
    assistantChatMock.mockRejectedValue(
      new ApiError(422, "Some fields are invalid", [
        { field: "messages.1.role", message: "Conversation roles must alternate." },
      ]),
    );
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Open CareerOS AI assistant" }));
    const prompt = await screen.findByRole("button", { name: "How can I tailor my resume to a role?" });
    await waitFor(() => expect(prompt).toBeEnabled());
    fireEvent.click(prompt);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "messages.1.role: Conversation roles must alternate.",
    );
  });

  it("can send a new turn after a failed user turn without losing either message", async () => {
    assistantStatusMock.mockResolvedValue({ configured: true, missing_env: null });
    assistantChatMock
      .mockResolvedValueOnce({ ok: false, error: "The AI provider is temporarily unavailable." })
      .mockResolvedValueOnce({ ok: true, answer: "Here is some guidance." });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Open CareerOS AI assistant" }));
    const composer = await screen.findByRole("textbox", { name: "Message CareerOS AI" });
    await waitFor(() => expect(composer).toBeEnabled());
    fireEvent.change(composer, { target: { value: "First question" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText("The AI provider is temporarily unavailable.")).toBeInTheDocument();

    fireEvent.change(composer, { target: { value: "Follow-up question" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("Here is some guidance.")).toBeInTheDocument();
    expect(assistantChatMock).toHaveBeenLastCalledWith([
      { role: "user", content: "First question" },
      { role: "user", content: "Follow-up question" },
    ]);
  });

  it("shows provider errors and allows retrying the failed conversation", async () => {
    assistantStatusMock.mockResolvedValue({ configured: true, missing_env: null });
    assistantChatMock
      .mockResolvedValueOnce({
        ok: false,
        error: "AI assistant is temporarily at capacity; try again shortly.",
      })
      .mockResolvedValueOnce({ ok: true, answer: "Try a focused portfolio project." });
    renderPanel();

    fireEvent.click(screen.getByRole("button", { name: "Open CareerOS AI assistant" }));
    const composer = await screen.findByRole("textbox", { name: "Message CareerOS AI" });
    await waitFor(() => expect(composer).toBeEnabled());
    fireEvent.change(composer, { target: { value: "What project should I build?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));

    expect(
      await screen.findByText("AI assistant is temporarily at capacity; try again shortly."),
    ).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Retry message" });
    fireEvent.click(retry);
    fireEvent.click(retry);

    expect(await screen.findByText("Try a focused portfolio project.")).toBeInTheDocument();
    expect(assistantChatMock).toHaveBeenCalledTimes(2);
    expect(screen.getAllByText("What project should I build?")).toHaveLength(1);
  });
});
