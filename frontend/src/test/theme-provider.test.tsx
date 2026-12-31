import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_INIT_SCRIPT, ThemeProvider, useTheme } from "@/components/theme-provider";

let systemDark: boolean;
const changeHandlers = new Set<() => void>();
let hydratedRoot: Root | null = null;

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
  document.head.querySelector('meta[name="theme-color"]')?.remove();
  const themeColor = document.createElement("meta");
  themeColor.name = "theme-color";
  themeColor.content = "#f8f9fc";
  document.head.append(themeColor);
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
  if (hydratedRoot) {
    act(() => hydratedRoot?.unmount());
    hydratedRoot = null;
  }
  cleanup();
  document.head.querySelector('meta[name="theme-color"]')?.remove();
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
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#15171c");

    fireEvent.click(screen.getAllByRole("button", { name: "Choose light" }).at(0)!);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("careeros-theme")).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#f8f9fc");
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
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#15171c");
  });

  it("defaults new visitors to System default and follows the operating system", () => {
    systemDark = true;
    render(
      <ThemeProvider>
        <Controls />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(screen.getByTestId("theme-preference")).toHaveTextContent("system");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#15171c");
    expect(localStorage.getItem("careeros-theme")).toBeNull();
    expect(changeHandlers.size).toBe(1);

    systemDark = false;
    act(() => changeHandlers.forEach((handler) => handler()));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(screen.getByTestId("theme-preference")).toHaveTextContent("system");
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#f8f9fc");
  });

  it("restores a saved System default preference and applies it before first paint", () => {
    systemDark = true;
    localStorage.setItem("careeros-theme", "system");
    render(
      <ThemeProvider>
        <Controls />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(screen.getByTestId("theme-preference")).toHaveTextContent("system");
    expect(changeHandlers.size).toBe(1);
  });

  it("uses the startup script to honor saved overrides and default to the system theme", () => {
    const initializeTheme = new Function(THEME_INIT_SCRIPT) as () => void;
    systemDark = true;
    initializeTheme();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#15171c");

    localStorage.setItem("careeros-theme", "light");
    initializeTheme();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#f8f9fc");

    localStorage.setItem("careeros-theme", "dark");
    initializeTheme();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#15171c");
  });

  it("applies the saved theme color before hydration without changing the server markup", async () => {
    localStorage.setItem("careeros-theme", "dark");
    const app = <ThemeProvider><Controls /></ThemeProvider>;
    const container = document.createElement("div");
    container.innerHTML = renderToString(app);
    document.body.append(container);

    const initializeTheme = new Function(THEME_INIT_SCRIPT) as () => void;
    initializeTheme();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      hydratedRoot = hydrateRoot(container, app);
    });

    expect(await screen.findByTestId("resolved-theme")).toHaveTextContent("dark");
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#15171c");
    expect(consoleError.mock.calls.flat().join(" ")).not.toMatch(/hydration|did not match/i);
    consoleError.mockRestore();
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
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#15171c");
    expect(changeHandlers.size).toBe(1);

    systemDark = false;
    act(() => changeHandlers.forEach((handler) => handler()));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute("content", "#f8f9fc");

    fireEvent.click(screen.getByRole("button", { name: "Choose light" }));
    expect(changeHandlers.size).toBe(0);
    systemDark = true;
    act(() => changeHandlers.forEach((handler) => handler()));
    expect(screen.getByTestId("resolved-theme")).toHaveTextContent("light");
    expect(localStorage.getItem("careeros-theme")).toBe("light");
  });
});
