/* @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import Page from "./page";
import RootLayout from "./layout";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const dataset = {
  name: "curated",
  revision: "curated.v1",
  patients: 12,
  asOf: "2026-01-01",
};
const connected = () => Response.json({ ready: true, dataset });
it("sets the page language", () => {
  const root = RootLayout({ children: <Page /> });
  expect(root.props.lang).toBe("en");
});
it("announces startup, shows a timestamped check, and never displays patient details", async () => {
  const health = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ ready: true, dataset, patient: "not for display" }),
    );
  vi.stubGlobal("fetch", health);
  render(<Page />);
  expect(screen.getByText("Synthetic data")).toBeDefined();
  expect(screen.getByRole("status").textContent).toContain("Checking hospital");
  expect(screen.getByRole("button").getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("button"));
  expect(health).toHaveBeenCalledTimes(1);
  await screen.findByRole("heading", { name: "Hospital connected" });
  expect(document.querySelector("time")?.dateTime).toBeTruthy();
  expect(screen.getByText("12 patients")).toBeDefined();
  expect(screen.getByText("curated.v1")).toBeDefined();
  expect(screen.getByText("2026-01-01")).toBeDefined();
  expect(screen.queryByText("not for display")).toBeNull();
  expect(health).toHaveBeenCalledWith(
    "/api/ready",
    expect.objectContaining({ cache: "no-store" }),
  );
});
it.each([
  ["outage", () => Response.json({ ready: false }, { status: 503 })],
  ["invalid response", () => Response.json({ ready: "false" })],
  ["offline", () => Promise.reject(new Error("private diagnostics"))],
] as const)("recovers from %s with an explicit retry", async (_, first) => {
  const health = vi
    .fn()
    .mockImplementationOnce(first)
    .mockResolvedValueOnce(connected());
  vi.stubGlobal("fetch", health);
  render(<Page />);
  await screen.findByRole("heading", { name: "Hospital unavailable" });
  expect(screen.queryByText("private diagnostics")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await screen.findByRole("heading", { name: "Hospital connected" });
  expect(document.querySelectorAll("li")).toHaveLength(2);
  expect(health).toHaveBeenCalledTimes(2);
});
it("keeps only the five newest checks in reverse chronological order", async () => {
  vi.stubGlobal("fetch", connected);
  vi.setSystemTime(1000);
  render(<Page />);
  await screen.findByRole("button", { name: "Check again" });
  for (let check = 2; check <= 6; check++) {
    vi.setSystemTime(check * 1000);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByRole("button", { name: "Check again" });
  }
  const checks = screen.getAllByRole("listitem");
  expect(checks).toHaveLength(5);
  expect(checks.map((item) => item.querySelector("time")?.dateTime)).toEqual(
    [6, 5, 4, 3, 2].map((second) => new Date(second * 1000).toISOString()),
  );
});
it("refreshes when the dashboard becomes visible again and aborts pending checks on unmount", async () => {
  const health = vi
    .fn()
    .mockResolvedValueOnce(connected())
    .mockImplementationOnce(() => new Promise(() => {}));
  vi.stubGlobal("fetch", health);
  const view = render(<Page />);
  await screen.findByRole("heading", { name: "Hospital connected" });
  fireEvent(document, new Event("visibilitychange"));
  expect(health).toHaveBeenCalledTimes(2);
  view.unmount();
  expect(health.mock.calls[1]?.[1].signal.aborted).toBe(true);
});
it("clears the verified dataset on a failed recheck", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(connected())
      .mockResolvedValueOnce(Response.json({ ready: false }, { status: 503 })),
  );
  render(<Page />);
  await screen.findByText("12 patients");
  fireEvent.click(screen.getByRole("button", { name: "Check again" }));
  await screen.findByRole("heading", { name: "Hospital unavailable" });
  expect(screen.queryByText("12 patients")).toBeNull();
});
