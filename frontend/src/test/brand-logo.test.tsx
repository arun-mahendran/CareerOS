import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Logo } from "@/components/brand";
import { ThemeProvider, useTheme } from "@/components/theme-provider";

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  return <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme}</button>;
}

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark");
  localStorage.clear();
});

it("keeps the shared transparent logo and switches its wordmark overlay with the theme", async () => {
  render(
    <ThemeProvider>
      <Logo to={null} />
      <ThemeToggle />
    </ThemeProvider>,
  );

  const logo = screen.getByRole("img", { name: "CareerOS" });
  const overlay = logo.parentElement?.querySelector("svg");
  expect(overlay).toHaveClass("opacity-0", "dark:opacity-100");
  expect(logo.parentElement).not.toHaveClass("dark:bg-white");
  expect(overlay?.querySelectorAll("image")).toHaveLength(2);

  fireEvent.click(screen.getByRole("button", { name: "light" }));
  expect(await screen.findByRole("button", { name: "dark" })).toBeVisible();
  expect(overlay).toHaveClass("dark:opacity-100");

  fireEvent.click(screen.getByRole("button", { name: "dark" }));
  expect(await screen.findByRole("button", { name: "light" })).toBeVisible();
});
