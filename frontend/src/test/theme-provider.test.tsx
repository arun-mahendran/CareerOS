import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider, useTheme } from "@/components/theme-provider";

let systemDark: boolean;
const changeHandlers = new Set<() => void>();

function Controls() {
  const { theme, preference, setTheme } = useTheme();
  return (
    <div>
      <output data-testid="resolved-theme">{theme}</output>
      <output data-testid="theme-preference">{preference}</output>
      <button onClick={() => setTheme("light")}>Choose light</button>
      <button onClick={() => setTheme("dark")}>Choose dark</button>
      <button onClick={() => setTheme("system")}>Choose system</button>
    </div>
  );
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
  systemDark = false;
  changeHandlers.clear();
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      get matches() {
        return systemDark;
      },
      addEventListener: (_type: string, handler: () => void) => changeHandlers.add(handler),
      removeEventListener: (_type: string, handler: () => void) => changeHandlers.delete(handler),
      addListener: (handler: () => void) => changeHandlers.add(handler),
      removeListener: (handler: () => void) => changeHandlers.delete(handler),
    })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

describe("Shared CareerOS theme", () => {
  it("updates every consumer and persists explicit selections", () => {
    render(
      <ThemeProvider>
        <Controls />
        <Controls />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Choose dark" }).at(0)!);
    expect(screen.getAllByTestId("resolved-theme").map((node) => node.textContent)).toEqual([
      "dark",
      "dark",
    ]);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("careeros-theme")).toBe("dark");

    fireEvent.click(screen.getAllByRole("button", { name: "Choose light" }).at(0)!);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("careeros-theme")).toBe("light");
  });

  it("restores an existing explicit preference instead of replacing it with the OS theme", () => {
    systemDark = false;
    localStorage.setItem("careeros-theme", "dark");
    render(
      <ThemeProvider>
        <Controls />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(screen.getByTestId("theme-preference")).toHaveTextContent("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("defaults new visitors to light even when the operating system is dark", () => {
    systemDark = true;
    render(
      <ThemeProvider>
        <Controls />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(screen.getByTestId("theme-preference")).toHaveTextContent("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("careeros-theme")).toBeNull();
    expect(changeHandlers.size).toBe(0);
  });

  it("follows OS changes only while System default is selected", () => {
    systemDark = true;
    render(
      <ThemeProvider>
        <Controls />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Choose system" }));
    expect(localStorage.getItem("careeros-theme")).toBe("system");
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(changeHandlers.size).toBe(1);

    systemDark = false;
    act(() => changeHandlers.forEach((handler) => handler()));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Choose light" }));
    expect(changeHandlers.size).toBe(0);
    systemDark = true;
    act(() => changeHandlers.forEach((handler) => handler()));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(localStorage.getItem("careeros-theme")).toBe("light");
  });
});
