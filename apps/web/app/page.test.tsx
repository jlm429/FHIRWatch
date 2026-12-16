/* @vitest-environment jsdom */
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import Page from "./page";
import { presets } from "../../../tools/fixtures/catalog.json";
import RootLayout from "./layout";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const dataset = {
  name: "curated",
  historyStart: "2024-01-01",
  digest: "x".repeat(64),
  revision: "curated.v1",
  patients: 12,
  asOf: "2026-01-01",
};
const connected = () => Response.json({ ready: true, dataset });
const { loadCatalog, runQuery } = vi.hoisted(() => ({
  loadCatalog: vi.fn(),
  runQuery: vi.fn(),
}));
vi.mock("./run-client", () => ({ loadCatalog, runQuery }));
const catalog = {
  dataset,
  presets,
  gap: true,
  terminologyDigest: "a".repeat(64),
};
const trace = [{ resource: "Patient", pages: 1, records: 12 }];
const row = {
  id: "Demo",
  age: null,
  gender: null,
  group: "all",
  status: "roster",
  reason: "All patients",
  evidence: [
    { resource: "Patient/Demo", version: "1", detail: "Roster evidence" },
  ],
};
const roster = {
  provenance: {
    kind: "builder",
    templateId: "roster",
    revision: 1,
    edited: false,
  },
  runId: "demo-run",
  trace,
  queryDigest: "query",
  datasetDigest: dataset.digest,
  terminologyDigest: catalog.terminologyDigest,
  engine: "demo-engine",
  elapsedMs: 123,
  eligible: 12,
  matched: 12,
  unknown: 0,
  uncertainEligibility: 0,
  interval: null,
  groups: [],
  rows: [row],
};
const gaps = {
  ...roster,
  eligible: 3,
  matched: 1,
  unknown: 1,
  interval: { start: "2025-01-02", endExclusive: "2026-01-02" },
  rows: [
    { ...row, status: "gap", reason: "No qualifying result" },
    { ...row, id: "Unclear", status: "unclear", reason: "Preliminary" },
    { ...row, id: "Recorded", status: "recorded", reason: "Result present" },
    { ...row, id: "Excluded", status: "excluded", reason: "Outside cohort" },
  ],
};
beforeEach(() => {
  loadCatalog.mockReset().mockResolvedValue(catalog);
  runQuery
    .mockReset()
    .mockImplementation(async (query) => ({ ...roster, query }));
  vi.stubGlobal("fetch", connected);
});
const button = (name: string) => screen.getByRole("button", { name });
const select = (name: string, value: string) =>
  fireEvent.change(screen.getByRole("combobox", { name }), {
    target: { value },
  });
const chooseGap = () => select("Preset", "hba1cGap");

it("sets the page language", () => {
  const root = RootLayout({ children: <Page /> });
  expect(root.props.lang).toBe("en");
});
it("announces startup, shows a timestamped check, and ignores extra readiness fields", async () => {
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
  expect(
    screen.getByText("2026-01-01", { selector: ".source-meta strong" }),
  ).toBeDefined();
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
  const checks = [...document.querySelectorAll("ol li")];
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

it("requires a matching catalog and retries that stage before requesting a roster", async () => {
  const health = vi.fn(connected);
  vi.stubGlobal("fetch", health);
  loadCatalog.mockResolvedValueOnce({
    ...catalog,
    dataset: { ...dataset, digest: "wrong" },
  });
  render(<Page />);
  await screen.findByText("Presets unavailable");
  expect(runQuery).not.toHaveBeenCalled();
  fireEvent.click(button("Retry"));
  await screen.findByText("Demo");
  expect(health).toHaveBeenCalledTimes(1);
  expect(runQuery).toHaveBeenCalledTimes(1);
  expect(runQuery.mock.calls[0]?.[0]).toMatchObject({
    population: { everyone: true },
    criteria: { everyone: true },
  });
  fireEvent.click(button("Check again"));
  await screen.findByRole("heading", { name: "Hospital connected" });
  expect(runQuery).toHaveBeenCalledTimes(1);
});
it("opens the roster, inspects evidence, edits and runs the preset, then resets without submitting", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Inspect Demo"));
  expect(screen.getByText("Roster evidence")).toBeDefined();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByText("Roster evidence")).toBeNull();
  expect(document.activeElement).toBe(button("Inspect Demo"));
  chooseGap();
  expect(screen.getByText(/Previous results/)).toBeDefined();
  const field = screen.getByRole("spinbutton", { name: /Lookback/ });
  fireEvent.change(field, { target: { value: "25" } });
  fireEvent.click(button("Run"));
  expect(screen.getByText(/whole number/)).toBeDefined();
  expect(document.activeElement).toBe(field);
  expect(runQuery).toHaveBeenCalledTimes(1);
  fireEvent.change(field, { target: { value: "12" } });
  runQuery.mockImplementationOnce(async (query) => ({ ...gaps, query }));
  fireEvent.click(button("Run"));
  await screen.findByText("No qualifying result");
  expect(runQuery.mock.calls[1]?.[0].criteria.all[0].months).toBe(12);
  expect(screen.getByText(/1 of 3/)).toBeDefined();
  expect(screen.getByText("Preliminary")).toBeDefined();
  fireEvent.click(button("Inspect Demo"));
  expect(screen.getByText("Roster evidence")).toBeDefined();
  expect(screen.getAllByText(/2025-01-02/).length).toBeGreaterThan(0);
  fireEvent.click(button("Close Demo"));
  fireEvent.click(screen.getByText("Run details"));
  expect(screen.getByText(/LOINC 4548-4/)).toBeDefined();
  expect(screen.getByText("demo-engine")).toBeDefined();
  expect(screen.getByText(/GET .*Patient/)).toBeDefined();
  fireEvent.click(button("Reset"));
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(runQuery).toHaveBeenCalledTimes(2);
});
it("cancels a running query and ignores late success and progress after retry", async () => {
  const pending = Promise.withResolvers<unknown>();
  runQuery.mockImplementationOnce((_q, _c, _signal, progress) => {
    progress({ stage: "search", pages: 2, trace, runId: "r1" });
    return pending.promise;
  });
  render(<Page />);
  await screen.findByText(/2 pages/);
  fireEvent.click(button("Cancel"));
  expect(runQuery.mock.calls[0]?.[2].aborted).toBe(true);
  expect(screen.getByText(/cancelled/i)).toBeDefined();
  fireEvent.click(button("Run"));
  await screen.findByText("Demo");
  await act(async () => {
    runQuery.mock.calls[0]?.[3]({
      stage: "late event",
      pages: 8,
      trace,
      runId: "r1",
    });
    pending.resolve({ ...gaps, query: runQuery.mock.calls[0]?.[0] });
  });
  expect(screen.queryByText(/late event|Preliminary/)).toBeNull();
  expect(screen.getByText("Demo")).toBeDefined();
});
it("clears previous counts on failure, shows the partial trace and retries the same query", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  chooseGap();
  runQuery.mockImplementationOnce(async (_q, _c, _signal, progress) => {
    progress({ stage: "search", pages: 1, trace, runId: "r1" });
    throw new Error("Check the hospital.");
  });
  fireEvent.click(button("Run"));
  await screen.findByText("Search incomplete");
  expect(screen.queryByText("Demo")).toBeNull();
  expect(screen.getByText(/GET .*Patient/)).toBeDefined();
  runQuery.mockImplementationOnce(async (query) => ({
    ...gaps,
    query,
    eligible: 0,
    rows: [],
    matched: 0,
    unknown: 0,
  }));
  fireEvent.click(button("Retry"));
  await screen.findByText("No eligible patients");
  expect(runQuery.mock.calls[1]?.[0]).toEqual(runQuery.mock.calls[2]?.[0]);
});
it("limits the scale dataset to roster runs", async () => {
  loadCatalog.mockResolvedValueOnce({ ...catalog, gap: false, presets: [] });
  render(<Page />);
  await screen.findByText("Demo");
  expect(screen.queryByRole("combobox", { name: "Preset" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Simulate" })).toBeNull();
});

it("marks both source bounds as dates so they remain readable on narrow cards", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  expect(
    Array.from(document.querySelectorAll(".source-card time"), (node) =>
      node.getAttribute("datetime"),
    ),
  ).toEqual([dataset.historyStart, dataset.asOf]);
});

it("requires explicit submission for every frozen template", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  for (const [index, preset] of presets.entries()) {
    select("Preset", preset.id);
    expect(runQuery).toHaveBeenCalledTimes(index + 1);
    fireEvent.click(button("Run"));
    await screen.findByText("Demo");
    expect(runQuery.mock.calls.at(-1)?.[0]).toEqual(preset.query);
    expect(runQuery.mock.calls.at(-1)?.[4]).toEqual({
      kind: "preset",
      templateId: preset.id,
      revision: 1,
      edited: false,
    });
  }
});

it("composes nested AND/OR, validates age bounds and removes a group", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Add rule to Population"));
  const max = screen.getByRole("spinbutton", { name: /Max age/ });
  fireEvent.input(max, { target: { value: "10" } });
  fireEvent.click(button("Run"));
  expect(screen.getByText(/minimum cannot exceed/i)).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(1);
  fireEvent.input(max, { target: { value: "25" } });
  fireEvent.click(button("Add rule to Criteria"));
  fireEvent.click(button("Add group to Criteria"));
  select("Criteria 2 rule 1", "medicationOrder");
  fireEvent.click(button("Add rule to Criteria 2"));
  select("Criteria 2 rule 2", "immunization");
  select("Criteria 2 operator", "any");
  select("Group by", "ageBand");
  expect(screen.getByText(/ AND .* OR /)).toBeDefined();
  fireEvent.click(button("Run"));
  await screen.findByText("Demo");
  const query = runQuery.mock.calls.at(-1)?.[0];
  expect(query.population.all).toEqual([{ kind: "age", min: 18, max: 25 }]);
  expect(query.groupBy).toBe("ageBand");
  expect(
    query.criteria.all.find((r: { any?: unknown }) => r.any).any,
  ).toHaveLength(2);
  fireEvent.click(button("Remove Criteria group 2"));
  fireEvent.click(button("Remove Criteria rule 1"));
  expect(
    screen.queryByRole("combobox", { name: "Criteria 1 rule 1" }),
  ).toBeNull();
  expect(runQuery).toHaveBeenCalledTimes(2);
});

it.each(["Explore", "Simulate"])(
  "does not omit a malformed optional age in %s",
  async (mode) => {
    render(<Page />);
    await screen.findByText("Demo");
    if (mode === "Simulate") {
      fireEvent.click(button("Simulate"));
      select("Event", "outbreak");
    } else {
      fireEvent.click(button("Add rule to Population"));
    }
    const max = screen.getByRole("spinbutton", { name: "Max age" });
    // Chrome exposes both a partial exponent and a cleared number as "".
    const validity = { badInput: true };
    Object.defineProperty(max, "validity", { value: validity });
    fireEvent.input(max, { target: { value: "" } });
    fireEvent.click(button("Run"));
    expect(runQuery).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(max);
    expect(screen.getByText(/Use whole ages/)).toBeDefined();

    validity.badInput = false;
    const clear = mode === "Explore";
    fireEvent.input(max, { target: { value: clear ? "" : "40" } });
    expect(screen.queryByText(/Use whole ages/)).toBeNull();
    fireEvent.click(button("Run"));
    await screen.findByText("Demo");
    expect(runQuery.mock.calls[1]?.[0].population.all[0]).toEqual(
      clear ? { kind: "age", min: 18 } : { kind: "age", min: 0, max: 40 },
    );
  },
);

it("keeps simulation provenance and copies translated event parameters without auto-running", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Simulate"));
  fireEvent.change(screen.getByRole("spinbutton", { name: /Lookback/ }), {
    target: { value: "6" },
  });
  expect(runQuery).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Run"));
  await screen.findByText("Demo");
  expect(runQuery.mock.calls[1]?.[4]).toEqual({
    kind: "simulation",
    templateId: "recall",
    revision: 1,
    edited: true,
  });
  expect(runQuery.mock.calls[1]?.[0].criteria.all[0].months).toBe(6);
  select("Event", "outbreak");
  fireEvent.input(screen.getByRole("spinbutton", { name: /Max age/ }), {
    target: { value: "30" },
  });
  fireEvent.click(button("Open in Explore"));
  expect(screen.getByRole("combobox", { name: "Preset" })).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(2);
  fireEvent.click(button("Run"));
  await screen.findByText("Demo");
  expect(runQuery.mock.calls[2]?.[4]).toEqual({
    kind: "simulation",
    templateId: "outbreak",
    revision: 1,
    edited: true,
  });
  expect(runQuery.mock.calls[2]?.[0].population.all[0].max).toBe(30);
});

it("prevents an implicit event submission and rejects a blank recall window", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Simulate"));
  const field = screen.getByRole("spinbutton", { name: /Lookback/ });
  expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
  fireEvent.change(field, { target: { value: "" } });
  fireEvent.click(button("Run"));
  expect(runQuery).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(field);
  expect(screen.getByText(/whole number/)).toBeDefined();
  fireEvent.click(button("Reset"));
  expect(screen.getByDisplayValue("12")).toBeDefined();
});

it("limits combined population and criteria depth and leaf count", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Add group to Population"));
  expect(
    screen.queryByRole("button", { name: "Add group to Population 1" }),
  ).toBeNull();
  for (let i = 0; i < 7; i++) fireEvent.click(button("Add rule to Criteria"));
  expect(button("Add rule to Population 1").hasAttribute("disabled")).toBe(
    true,
  );
  expect(button("Add group to Criteria").hasAttribute("disabled")).toBe(true);
  fireEvent.click(button("Remove Population 1 rule 1"));
  expect(button("Add group to Criteria").hasAttribute("disabled")).toBe(false);
  expect(screen.queryByRole("group", { name: "Population 1" })).toBeNull();
});

it("edits evidence and toggles history for a manual query independently of simulation", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Add rule to Criteria"));
  select("Criteria rule 1", "observation");
  select("Evidence", "noRecord");
  fireEvent.click(screen.getByLabelText("All available history"));
  expect(screen.queryByRole("spinbutton", { name: /Lookback/ })).toBeNull();
  fireEvent.click(button("Simulate"));
  fireEvent.click(button("Explore"));
  fireEvent.click(button("Run"));
  await screen.findByText("Demo");
  expect(runQuery.mock.calls[1]?.[4]).toEqual({
    kind: "builder",
    templateId: "roster",
    revision: 1,
    edited: true,
  });
  expect(runQuery.mock.calls[1]?.[0].criteria.all[0]).toEqual({
    kind: "observation",
    set: "hba1c.v1",
    expect: "noRecord",
  });
  fireEvent.click(screen.getByLabelText("All available history"));
  expect(screen.getByDisplayValue("12")).toBeDefined();
});
