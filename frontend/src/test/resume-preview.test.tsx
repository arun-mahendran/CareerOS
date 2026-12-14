import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResumePreview } from "@/components/resume/preview";
import { emptyResume } from "@/lib/resume/model";
import {
  measureResumeDocument,
  RESUME_PAGE_GAP,
  RESUME_PAGE_HEIGHT,
} from "@/lib/resume/pagination";

// jsdom has no layout engine. Supply measured geometry while exercising the real
// paginator, resume document renderer, navigation and export ref.
vi.mock("@/lib/resume/pagination", async (original) => ({
  ...(await original<typeof import("@/lib/resume/pagination")>()),
  measureResumeDocument: vi.fn(),
}));

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.mocked(measureResumeDocument).mockReturnValue({
    pageContentHeight: 1000,
    headerHeight: 100,
    sections: [
      { key: "summary", leadingHeight: 30, blocks: [{ id: "summary", height: 120, gapBefore: 0 }] },
    ],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Resume workspace preview", () => {
  it("zooms and fits without repaginating or changing document dimensions", () => {
    const data = { ...emptyResume(), summary: "The saved summary." };
    const ref = createRef<HTMLDivElement>();
    render(<ResumePreview ref={ref} data={data} template="ats" workspaceControls />);
    const document = ref.current;
    const measurements = vi.mocked(measureResumeDocument).mock.calls.length;
    expect(screen.getByText("60%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText("70%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    fireEvent.click(screen.getByRole("button", { name: "Fit to width" }));
    expect(screen.getByRole("button", { name: "Fit to width" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(ref.current).toBe(document);
    expect(ref.current?.querySelectorAll(".rd-page")).toHaveLength(1);
    expect(measureResumeDocument).toHaveBeenCalledTimes(measurements);
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });

  it("renders multiple pages and navigates without removing pages from the PDF export", () => {
    const data = emptyResume();
    data.skills = [
      { id: "first", category: "Tools", skills: ["React"] },
      { id: "second", category: "Languages", skills: ["TypeScript"] },
    ];
    vi.mocked(measureResumeDocument).mockReturnValue({
      pageContentHeight: 1000,
      headerHeight: 100,
      sections: [
        {
          key: "skills",
          leadingHeight: 30,
          blocks: [
            { id: "skills:first", height: 600, gapBefore: 0 },
            { id: "skills:second", height: 600, gapBefore: 0 },
          ],
        },
      ],
    });
    const ref = createRef<HTMLDivElement>();
    render(<ResumePreview ref={ref} data={data} template="ats" workspaceControls />);
    const scroller = screen.getByRole("region", { name: "Resume document pages" });
    const scroll = vi.fn();
    scroller.scrollTo = scroll;
    expect(ref.current?.querySelectorAll(".rd-page")).toHaveLength(2);
    expect(ref.current).toHaveTextContent("React");
    expect(ref.current).toHaveTextContent("TypeScript");
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByRole("combobox", { name: "Page number" })).toHaveValue("2");
    expect(scroll).toHaveBeenLastCalledWith({ top: (RESUME_PAGE_HEIGHT + RESUME_PAGE_GAP) * 0.6 });
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(screen.getByRole("combobox", { name: "Page number" })).toHaveValue("1");
    expect(ref.current?.querySelectorAll(".rd-page")).toHaveLength(2);
    fireEvent.scroll(scroller, {
      target: { scrollTop: (RESUME_PAGE_HEIGHT + RESUME_PAGE_GAP) * 0.6 },
    });
    expect(screen.getByRole("combobox", { name: "Page number" })).toHaveValue("2");
  });

  it("opens fullscreen, tracks Escape/browser exit and reports failures", async () => {
    render(<ResumePreview data={emptyResume()} template="ats" workspaceControls />);
    const panel = screen
      .getByRole("button", { name: "Fullscreen preview" })
      .closest("div.flex.h-full")!;
    const request = vi.fn(async () => {
      Object.defineProperty(document, "fullscreenElement", { configurable: true, value: panel });
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    Object.defineProperty(panel, "requestFullscreen", { configurable: true, value: request });
    fireEvent.click(screen.getByRole("button", { name: "Fullscreen preview" }));
    expect(await screen.findByRole("button", { name: "Exit fullscreen" })).toBeInTheDocument();
    act(() => {
      Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    expect(screen.getByRole("button", { name: "Fullscreen preview" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    request.mockRejectedValueOnce(new Error("Denied"));
    fireEvent.click(screen.getByRole("button", { name: "Fullscreen preview" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Fullscreen could not be opened"),
    );
  });

  it("does not repaginate when an unchanged preview's parent rerenders", () => {
    const data = emptyResume();
    const { rerender } = render(<ResumePreview data={data} template="ats" workspaceControls />);
    const count = vi.mocked(measureResumeDocument).mock.calls.length;
    rerender(<ResumePreview data={data} template="ats" workspaceControls />);
    expect(measureResumeDocument).toHaveBeenCalledTimes(count);
  });

  it("measures outside a hidden mobile panel so PDF pagination stays available", () => {
    const { container, unmount } = render(
      <div hidden>
        <ResumePreview data={emptyResume()} template="ats" workspaceControls />
      </div>,
    );
    const measuredArticle = vi.mocked(measureResumeDocument).mock.calls.at(-1)![0];
    expect(document.body.contains(measuredArticle)).toBe(true);
    expect(container.contains(measuredArticle)).toBe(false);
    expect(measuredArticle.parentElement).toHaveAttribute("inert");
    unmount();
    expect(document.body.contains(measuredArticle)).toBe(false);
  });
});
