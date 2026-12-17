import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AdminPagination } from "@/components/admin/ui";

describe("AdminPagination", () => {
  it("renders company ranges and navigation without a page-size selector", () => {
    const onPageChange = vi.fn();
    render(<AdminPagination total={15} page={0} pageSize={10} itemLabel="companies" onPageChange={onPageChange} />);

    expect(screen.getByText("Showing 1–10 of 15 companies")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Page 1" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next page" })).toBeEnabled();
    expect(screen.queryByLabelText("Rows per page")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });

  it("disables forward navigation on the last partial page", () => {
    render(<AdminPagination total={15} page={1} pageSize={10} itemLabel="companies" onPageChange={vi.fn()} />);
    expect(screen.getByText("Showing 11–15 of 15 companies")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  });
});
