import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { RoadmapAdminContent, ROADMAP_CATALOG_SUMMARY, roadmapForSupportedRole } from "@/routes/_authenticated/admin.roadmaps";
import { ACTIVITIES, ROLE_ROADMAPS, TARGET_ROLE_NAMES } from "@/lib/roadmap/catalog";

const originalScrollIntoView = Element.prototype.scrollIntoView;

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
});

afterAll(() => {
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

describe("Admin Roadmaps", () => {
  it("counts unique configured roadmaps, phases, and learning topics", () => {
    const phaseCount = ROLE_ROADMAPS.reduce((total, roadmap) => total + roadmap.phases.length, 0);
    const topicIds = new Set(ROLE_ROADMAPS.flatMap((roadmap) => roadmap.phases.flatMap((phase) => phase.activities.filter((id) => !!ACTIVITIES[id]))));

    expect(TARGET_ROLE_NAMES).toHaveLength(7);
    expect(ROLE_ROADMAPS).toHaveLength(6);
    expect(ROADMAP_CATALOG_SUMMARY).toEqual({ roadmaps: 6, phases: phaseCount, topics: topicIds.size });
  });

  it("shows all supported roles and the existing shared Backend Engineer path", async () => {
    render(<RoadmapAdminContent />);
    expect(screen.getByText(`${ROLE_ROADMAPS[0]?.phases.length} phases`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox", { name: "Select career role" }));
    expect(await screen.findAllByRole("option")).toHaveLength(7);
    const search = await screen.findByPlaceholderText("Search career roles…");
    fireEvent.change(search, { target: { value: "Backend Engineer" } });
    const option = await screen.findByRole("option", { name: "Backend Engineer" });
    expect(screen.queryByRole("option", { name: "Backend Developer" })).not.toBeInTheDocument();
    fireEvent.keyDown(search, { key: "ArrowDown" });
    fireEvent.keyDown(option, { key: "Enter" });

    expect(await screen.findByText("Backend Engineer currently shares the Backend Developer learning path.")).toBeInTheDocument();
    expect(screen.getByText("06")).toBeInTheDocument();
    expect(roadmapForSupportedRole("Backend Engineer")).toBe(roadmapForSupportedRole("Backend Developer"));
    expect(roadmapForSupportedRole("Unsupported role")).toBeNull();
  });

  it("preserves accordion interaction and resets expanded phases after changing roles", async () => {
    render(<RoadmapAdminContent />);

    fireEvent.click(screen.getByRole("button", { name: /Foundations 3 topics/ }));
    expect(await screen.findByText("Solid JavaScript, TypeScript and version control.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox", { name: "Select career role" }));
    const search = await screen.findByPlaceholderText("Search career roles…");
    fireEvent.change(search, { target: { value: "Data Analyst" } });
    fireEvent.click(await screen.findByRole("option", { name: "Data Analyst" }));

    await waitFor(() => expect(screen.getByRole("combobox", { name: "Select career role" })).toHaveTextContent("Data Analyst"));
    expect(screen.queryByText("Solid JavaScript, TypeScript and version control.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Analysis 3 topics/ })).toHaveAttribute("aria-expanded", "false");
  }, 10000);
});
