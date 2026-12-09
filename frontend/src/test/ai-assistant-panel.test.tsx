import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AiAssistantPanel } from "@/components/ai-assistant-panel";

describe("AI assistant panel", () => {
  it("opens as unavailable chat and closes with Escape, restoring trigger focus", async () => {
    render(
      <AiAssistantPanel context="Overview" name="Arun">
        <button type="button" aria-label="Open CareerOS AI assistant">
          Ask AI
        </button>
      </AiAssistantPanel>,
    );

    const trigger = screen.getByRole("button", { name: "Open CareerOS AI assistant" });
    fireEvent.click(trigger);

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Context: Overview")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Chat unavailable");
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();

    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
