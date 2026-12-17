import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { RoleRequirementsPanel } from "@/routes/_authenticated/admin.roles";
import type { AdminRole } from "@/services/backend";

const roles: AdminRole[] = [
  {
    name: "Backend Developer",
    requirements: [
      { skill: "REST APIs", level: 75, importance: "REQUIRED", category: "Core", in_catalog: true },
      { skill: "AWS", level: 25, importance: "PREFERRED", category: "Cloud and DevOps", in_catalog: true },
    ],
  },
  {
    name: "Python Developer",
    requirements: [
      { skill: "Python", level: 75, importance: "REQUIRED", category: "Core", in_catalog: true },
    ],
  },
];
const originalScrollIntoView = Element.prototype.scrollIntoView;

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
});

afterAll(() => {
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

function RolePanelHarness() {
  const [selected, setSelected] = useState(roles[0] ?? null);
  return <RoleRequirementsPanel roles={roles} selectedRole={selected} onRoleSelect={setSelected} />;
}

describe("Admin Roles & Skills requirements", () => {
  it("searches and changes roles without retaining stale skill rows", async () => {
    render(<RolePanelHarness />);

    expect(screen.getByText("2 configured skills")).toBeInTheDocument();
    expect(screen.getByText("REST APIs")).toBeInTheDocument();
    expect(screen.getByText("AWS")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox", { name: "Select career role" }));
    const pickerSearch = await screen.findByPlaceholderText("Search career roles…");
    fireEvent.change(pickerSearch, { target: { value: "Python" } });
    const option = await screen.findByRole("option", { name: /Python Developer/ });
    expect(screen.queryByRole("option", { name: /Backend Developer/ })).not.toBeInTheDocument();
    fireEvent.keyDown(pickerSearch, { key: "ArrowDown" });
    fireEvent.keyDown(option, { key: "Enter" });

    await waitFor(() => expect(screen.getByText("1 configured skills")).toBeInTheDocument());
    expect(screen.getByText("Python")).toBeInTheDocument();
    expect(screen.queryByText("REST APIs")).not.toBeInTheDocument();
    expect(screen.queryByText("AWS")).not.toBeInTheDocument();
  });

  it("shows dynamic filter counts, proficiency labels, and the required-first all-skills order", () => {
    render(<RolePanelHarness />);

    const table = screen.getByRole("table");
    expect(table).toHaveClass("table-fixed");
    expect(Array.from(table.querySelectorAll("col")).map((column) => (column as HTMLElement).style.width)).toEqual([
      "28%", "26%", "23%", "23%",
    ]);
    expect(within(table).getAllByRole("row").map((row) => row.textContent)).toEqual([
      "SkillCategoryRequirementTarget proficiency",
      expect.stringContaining("REST APIs"),
      expect.stringContaining("AWS"),
    ]);
    expect(screen.getByText("2 configured skills").parentElement).toHaveTextContent(/1 required.*1 preferred/);
    expect(screen.getByRole("button", { name: "All skills (2)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Required (1)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preferred (1)" })).toBeInTheDocument();
    expect(screen.getByText("Advanced")).toBeInTheDocument();
    expect(screen.getByText("Beginner")).toBeInTheDocument();
    expect(screen.queryByText("75%")).not.toBeInTheDocument();
    expect(screen.queryByText("25%")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Preferred (1)" }));
    expect(within(screen.getByRole("table")).getByText("AWS")).toBeInTheDocument();
    expect(within(screen.getByRole("table")).queryByText("REST APIs")).not.toBeInTheDocument();
  });

  it("shows an empty state when there are no supported roles", () => {
    render(<RoleRequirementsPanel roles={[]} selectedRole={null} onRoleSelect={() => {}} />);
    expect(screen.getByText("No supported career roles are available.")).toBeInTheDocument();
  });
});
