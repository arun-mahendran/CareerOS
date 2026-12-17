import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PasswordRequirements } from "@/components/password-requirements";
import { getPasswordRequirements } from "@/lib/password-policy";

describe("password requirements", () => {
  it("does not require lowercase letters or numbers", () => {
    expect(getPasswordRequirements("PASSWORD!").valid).toBe(true);
    expect(getPasswordRequirements("Abcdefg!").valid).toBe(true);
  });

  it("reports each missing requirement independently", () => {
    expect(getPasswordRequirements("short!").requirements.map(({ met }) => met)).toEqual([
      false,
      false,
      true,
    ]);
    expect(getPasswordRequirements("password!").requirements.map(({ met }) => met)).toEqual([
      true,
      false,
      true,
    ]);
    expect(getPasswordRequirements("Password1").requirements.map(({ met }) => met)).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("counts Unicode characters and handles symbol characters", () => {
    expect(getPasswordRequirements("\u00c4bcdefg\ud83d\udc9a").valid).toBe(true);
  });

  it("shows satisfied requirements in green and exposes the strength label", () => {
    render(<PasswordRequirements password="Password!" />);

    expect(screen.getByText("At least 8 characters").parentElement).toHaveClass("text-emerald-600");
    expect(screen.getByText("One uppercase letter").parentElement).toHaveClass("text-emerald-600");
    expect(screen.getByText("One special character").parentElement).toHaveClass("text-emerald-600");
    expect(screen.getByLabelText("Password strength: Strong")).toBeInTheDocument();
  });

  it("keeps the strength area reserved without displaying it for an empty password", () => {
    const { container } = render(<PasswordRequirements password="" />);

    expect(screen.queryByText("Enter a password")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(container.querySelector(".password-strength")).toHaveClass("min-h-[13px]");
  });

  it("shows strength feedback as soon as the user types", () => {
    render(<PasswordRequirements password="abc" />);

    expect(screen.getByRole("status", { name: "Password strength: Weak" })).toBeInTheDocument();
  });
});
