import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LandingFaq } from "@/components/landing-faq";
import { PUBLIC_LANDING_FAQS } from "@/lib/public-faq";

describe("public landing FAQ", () => {
  it("renders all questions in order, collapsed initially", () => {
    render(<LandingFaq />);

    const triggers = screen.getAllByRole("button");
    expect(triggers.map((trigger) => trigger.textContent?.trim())).toEqual(
      PUBLIC_LANDING_FAQS.map(({ question }) => question),
    );
    expect(triggers.every((trigger) => trigger.getAttribute("aria-expanded") === "false")).toBe(
      true,
    );
    expect(screen.queryByText(PUBLIC_LANDING_FAQS[0]!.answer)).toBeNull();
    expect(triggers[0]?.querySelector(".lucide-plus")).toBeTruthy();
    expect(triggers[0]?.querySelector(".lucide-minus")).toHaveClass("hidden");
  });

  it("expands one answer at a time and switches plus/minus icons", async () => {
    render(<LandingFaq />);

    const first = screen.getByRole("button", { name: PUBLIC_LANDING_FAQS[0]!.question });
    const second = screen.getByRole("button", { name: PUBLIC_LANDING_FAQS[1]!.question });

    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(first).toHaveAttribute("data-state", "open");
    expect(await screen.findByText(PUBLIC_LANDING_FAQS[0]!.answer)).toBeTruthy();
    expect(first.querySelector(".lucide-plus")).toHaveClass("group-data-[state=open]:hidden");
    expect(first.querySelector(".lucide-minus")).toHaveClass("group-data-[state=open]:block");

    fireEvent.click(second);
    await waitFor(() => expect(first).toHaveAttribute("aria-expanded", "false"));
    expect(second).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByText(PUBLIC_LANDING_FAQS[1]!.answer)).toBeTruthy();
  });

  it("moves focus between questions with arrow-key navigation", () => {
    render(<LandingFaq />);

    const first = screen.getByRole("button", { name: PUBLIC_LANDING_FAQS[0]!.question });
    const second = screen.getByRole("button", { name: PUBLIC_LANDING_FAQS[1]!.question });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowDown" });

    expect(second).toHaveFocus();
  });
});
