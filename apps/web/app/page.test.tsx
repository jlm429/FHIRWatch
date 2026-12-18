/* @vitest-environment jsdom */
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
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
const chooseGap = () => fireEvent.click(button("Missing HbA1c results"));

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
  expect(screen.queryByText(/Previous results/)).toBeNull();
  expect(screen.queryByText("Demo")).toBeNull();
  const field = screen.getByRole("spinbutton", { name: /Lookback/ });
  fireEvent.change(field, { target: { value: "25" } });
  fireEvent.click(button("Find record gaps"));
  expect(screen.getByText(/whole number/)).toBeDefined();
  expect(document.activeElement).toBe(field);
  expect(runQuery).toHaveBeenCalledTimes(1);
  fireEvent.change(field, { target: { value: "12" } });
  runQuery.mockImplementationOnce(async (query) => ({ ...gaps, query }));
  fireEvent.click(button("Find record gaps"));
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
  fireEvent.click(button("Refresh roster"));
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
  fireEvent.click(button("Find record gaps"));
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
  expect(
    screen.queryByRole("button", { name: "Medication recall" }),
  ).toBeNull();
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
  fireEvent.click(button("Build your own"));
  for (const [index, preset] of presets.entries()) {
    select("Preset", preset.id);
    expect(runQuery).toHaveBeenCalledTimes(index + 1);
    fireEvent.click(button("Find patients"));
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
  fireEvent.click(button("Build your own"));
  fireEvent.click(button("Add rule to Population"));
  const max = screen.getByRole("spinbutton", { name: /Max age/ });
  fireEvent.input(max, { target: { value: "10" } });
  fireEvent.click(button("Find patients"));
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
  fireEvent.click(button("Find patients"));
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
      fireEvent.click(button("Disease outbreak"));
    } else {
      fireEvent.click(button("Build your own"));
      fireEvent.click(button("Add rule to Population"));
    }
    const max = screen.getByRole("spinbutton", { name: "Max age" });
    // Chrome exposes both a partial exponent and a cleared number as "".
    const validity = { badInput: true };
    Object.defineProperty(max, "validity", { value: validity });
    const action =
      mode === "Simulate" ? "Check vaccination records" : "Find patients";
    fireEvent.input(max, { target: { value: "" } });
    fireEvent.click(button(action));
    expect(runQuery).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(max);
    expect(screen.getByText(/Use whole ages/)).toBeDefined();

    validity.badInput = false;
    const clear = mode === "Explore";
    fireEvent.input(max, { target: { value: clear ? "" : "40" } });
    expect(screen.queryByText(/Use whole ages/)).toBeNull();
    fireEvent.click(button(action));
    await screen.findByText("Demo");
    expect(runQuery.mock.calls[1]?.[0].population.all[0]).toEqual(
      clear ? { kind: "age", min: 18 } : { kind: "age", min: 0, max: 40 },
    );
  },
);

it("keeps simulation provenance and copies translated event parameters without auto-running", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Medication recall"));
  fireEvent.change(screen.getByRole("spinbutton", { name: /Lookback/ }), {
    target: { value: "6" },
  });
  expect(runQuery).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Find patients with orders"));
  await screen.findByText("Demo");
  expect(runQuery.mock.calls[1]?.[4]).toEqual({
    kind: "simulation",
    templateId: "recall",
    revision: 1,
    edited: true,
  });
  expect(runQuery.mock.calls[1]?.[0].criteria.all[0].months).toBe(6);
  fireEvent.click(button("Disease outbreak"));
  fireEvent.input(screen.getByRole("spinbutton", { name: /Max age/ }), {
    target: { value: "30" },
  });
  fireEvent.click(button("Open in Explore"));
  expect(screen.getByRole("combobox", { name: "Preset" })).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(2);
  fireEvent.click(button("Find patients"));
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
  fireEvent.click(button("Medication recall"));
  const field = screen.getByRole("spinbutton", { name: /Lookback/ });
  expect(fireEvent.keyDown(field, { key: "Enter" })).toBe(false);
  fireEvent.change(field, { target: { value: "" } });
  fireEvent.click(button("Find patients with orders"));
  expect(runQuery).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(field);
  expect(screen.getByText(/whole number/)).toBeDefined();
  fireEvent.click(button("Reset"));
  expect(screen.getByDisplayValue("12")).toBeDefined();
});

it("limits combined population and criteria depth and leaf count", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Build your own"));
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
  fireEvent.click(button("Build your own"));
  fireEvent.click(button("Add rule to Criteria"));
  select("Criteria rule 1", "observation");
  select("Evidence", "noRecord");
  fireEvent.click(screen.getByLabelText("All available history"));
  expect(screen.queryByRole("spinbutton", { name: /Lookback/ })).toBeNull();
  fireEvent.click(button("Medication recall"));
  fireEvent.click(button("Build your own"));
  fireEvent.click(button("Find patients"));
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

it("guides all six questions without searching until the named action", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  expect(
    screen.getByRole("heading", { name: "Population Explorer" }),
  ).toBeDefined();
  const questions = [
    ["Missing HbA1c results", "Find record gaps", "hba1cGap"],
    ["Diabetes across groups", "Compare groups", "prevalence"],
    ["Diabetes over age 65", "Find patients", "conditionOver65"],
    [
      "Product A orders over age 65",
      "Find patients with orders",
      "orderOver65",
    ],
    ["Medication recall", "Find patients with orders", "recall"],
    ["Disease outbreak", "Check vaccination records", "outbreak"],
  ] as const;
  for (const [index, [question, action, id]] of questions.entries()) {
    fireEvent.click(button(question));
    expect(button(question).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Who will we check?")).toBeDefined();
    expect(runQuery).toHaveBeenCalledTimes(index + 1);
    fireEvent.click(button(action));
    await screen.findByText("Demo");
    expect(runQuery.mock.calls.at(-1)?.[0]).toEqual(
      presets.find((p) => p.id === id)?.query,
    );
    expect(runQuery.mock.calls.at(-1)?.[4].kind).toBe(
      index < 4 ? "preset" : "simulation",
    );
  }
});

it("distinguishes a fictional lot notice from the actual order search and updates the dates", async () => {
  render(<Page />);
  await screen.findByText("Demo");
  fireEvent.click(button("Medication recall"));
  expect(screen.getByText(/packaging mix-up.*lot L-27/)).toBeDefined();
  expect(
    screen.getByText(
      /active or completed Product A order.*2 Jan 2025 through 1 Jan 2026/,
    ),
  ).toBeDefined();
  expect(screen.getByText(/cannot confirm dispensing/)).toBeDefined();
  fireEvent.change(screen.getByRole("spinbutton", { name: /Lookback/ }), {
    target: { value: "6" },
  });
  expect(screen.getByText(/2 Jul 2025 through 1 Jan 2026/)).toBeDefined();
  expect(screen.queryByText(/2 Jan 2025/)).toBeNull();
  fireEvent.click(button("Disease outbreak"));
  expect(screen.getByText(/regional alert/)).toBeDefined();
  expect(
    screen.getByText(/age 0 to 44.*no recorded completed Vaccine A dose/),
  ).toBeDefined();
  expect(screen.getByText(/immunity/)).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(1);
});

async function ask() {
  loadCatalog.mockResolvedValue({ ...catalog, gemmaEnabled: true });
  render(<Page />);
  await screen.findByLabelText("Your question");
  expect(runQuery).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Your question"), {
    target: { value: "Find patients over 65 with diabetes" },
  });
}
const responseDraft = () =>
  Response.json({
    kind: "draft",
    query: presets[0]!.query,
    provenance: {
      kind: "gemma",
      templateId: "conditionOver65",
      revision: 1,
      edited: false,
    },
  });
it("shows the interpreted query and runs once without a second click", async () => {
  await ask();
  const send = vi.fn().mockResolvedValue(responseDraft());
  vi.stubGlobal("fetch", send);
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText("Search summary");
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0]).toBe("/api/drafts");
  expect(JSON.parse(send.mock.calls[0]![1].body)).toEqual({
    question: "Find patients over 65 with diabetes",
  });
  await screen.findByText("Search complete.");
  expect(runQuery).toHaveBeenCalledTimes(1);
  expect(runQuery.mock.calls[0]![4].kind).toBe("gemma");
  expect(screen.queryByText(/out of date/i)).toBeNull();
  expect(screen.queryByRole("button", { name: "Find patients" })).toBeNull();
  expect(screen.getByText("Find patients over 65 with diabetes")).toBeDefined();
  expect(screen.getByText(/AI can make mistakes/i)).toBeDefined();
  expect(
    JSON.parse(
      screen.getByText("Query JSON").parentElement!.querySelector("pre")!
        .textContent!,
    ),
  ).toEqual(runQuery.mock.calls[0]![0]);
  fireEvent.click(button("Edit question"));
  expect(
    screen.getByDisplayValue("Find patients over 65 with diabetes"),
  ).toBeDefined();
});
it.each([
  ["clarify", "more detail"],
  ["unsupported", "cannot draft"],
  ["invalid", "unavailable"],
])("keeps the manual route for %s", async (kind, msg) => {
  await ask();
  vi.stubGlobal("fetch", async () => Response.json({ kind }));
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText(new RegExp(msg!, "i"));
  fireEvent.click(button("Back to search"));
  expect(button("Refresh roster")).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(0);
});
it("cancels a late Gemma reply after switching to a manual question", async () => {
  await ask();
  const pending = Promise.withResolvers<Response>();
  const send = vi.fn().mockReturnValue(pending.promise);
  vi.stubGlobal("fetch", send);
  fireEvent.click(button("Search with Gemma"));
  chooseGap();
  await act(async () => pending.resolve(responseDraft()));
  expect(send.mock.calls[0]![1].signal.aborted).toBe(true);
  expect(button("Find record gaps")).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(0);
});

it("blocks overlong questions intact and hides unrelated results", async () => {
  await ask();
  const field = screen.getByLabelText("Your question") as HTMLTextAreaElement;
  expect(field.maxLength).toBe(-1);
  fireEvent.change(field, { target: { value: "a".repeat(501) } });
  expect(button("Search with Gemma").hasAttribute("disabled")).toBe(true);
  expect(screen.getByText(/500 characters/)).toBeDefined();
  expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
});
it("offers a separate order search for unsupported lot receipt without running", async () => {
  await ask();
  fireEvent.change(screen.getByLabelText("Your question"), {
    target: { value: "Who received lot L-27?" },
  });
  vi.stubGlobal("fetch", async () => Response.json({ kind: "unsupported" }));
  fireEvent.click(button("Search with Gemma"));
  fireEvent.click(await screen.findByText("Review Product A order criteria"));
  expect(button("Find patients with orders")).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(0);
});
it("shows overall prevalence with no grouping selected", async () => {
  await ask();
  vi.stubGlobal("fetch", async () =>
    Response.json({
      kind: "draft",
      query: {
        ...presets.find((p) => p.id === "prevalence")!.query,
        groupBy: "none",
      },
      provenance: {
        kind: "gemma",
        templateId: "prevalence",
        revision: 1,
        edited: true,
      },
    }),
  );
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText("Search summary");
  expect(screen.getByText(/whole population/i)).toBeDefined();
  await screen.findByText("Search complete.");
  expect(runQuery.mock.calls[0]![0].groupBy).toBe("none");
});

it("offers a combined age and lab question as a draft example only", async () => {
  await ask();
  const sample =
    "Show me diabetic patients between 50 and 70 who haven't had an A1c test in nine months";
  fireEvent.click(button("Try “" + sample + "”"));
  expect(screen.getByDisplayValue(sample)).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(0);
});

it("asks a targeted follow-up, preserving the original and searching automatically", async () => {
  await ask();
  const question = "Show older patients with diabetes";
  fireEvent.change(screen.getByLabelText("Your question"), {
    target: { value: question },
  });
  const prompt = "What minimum age should I use?";
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ kind: "clarify", message: prompt }))
    .mockResolvedValueOnce(responseDraft());
  vi.stubGlobal("fetch", send);
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText(prompt);
  const answer = screen.getByLabelText("Your answer");
  await waitFor(() => expect(document.activeElement).toBe(answer));
  expect(screen.getByDisplayValue(question)).toBeDefined();
  expect(button("Continue search").hasAttribute("disabled")).toBe(true);
  fireEvent.change(answer, { target: { value: " 66 and older " } });
  fireEvent.click(button("Continue search"));
  await screen.findByText("Search summary");
  expect(JSON.parse(send.mock.calls[1]![1].body)).toEqual({
    question,
    answer: "66 and older",
  });
  await screen.findByText("Search complete.");
  expect(runQuery).toHaveBeenCalledTimes(1);
});

it("keeps a failed answer editable and resets it when the question changes", async () => {
  await ask();
  const send = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ kind: "clarify", message: "Which age range?" }),
    )
    .mockResolvedValueOnce(
      Response.json({ kind: "clarify", message: "Enter ages in years." }),
    )
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(
      Response.json({
        kind: "unsupported",
        message: "Only diabetes is available for this question.",
      }),
    );
  vi.stubGlobal("fetch", send);
  fireEvent.click(button("Search with Gemma"));
  const answer = await screen.findByLabelText("Your answer");
  fireEvent.change(answer, { target: { value: "x".repeat(161) } });
  expect(screen.getByText(/160 characters/)).toBeDefined();
  expect(button("Continue search").hasAttribute("disabled")).toBe(true);
  fireEvent.change(answer, { target: { value: "seniors" } });
  fireEvent.click(button("Continue search"));
  await screen.findByText("Enter ages in years.");
  expect(screen.getByDisplayValue("seniors")).toBeDefined();
  fireEvent.click(button("Continue search"));
  await screen.findByText(/unavailable/);
  expect(screen.getByDisplayValue("seniors")).toBeDefined();
  expect(
    screen.getByDisplayValue("Find patients over 65 with diabetes"),
  ).toBeDefined();
  fireEvent.change(screen.getByLabelText("Your question"), {
    target: { value: "Who has asthma?" },
  });
  expect(screen.queryByLabelText("Your answer")).toBeNull();
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText("Only diabetes is available for this question.");
  expect(JSON.parse(send.mock.calls[3]![1].body)).toEqual({
    question: "Who has asthma?",
  });
  expect(runQuery).toHaveBeenCalledTimes(0);
});

it("discards late follow-up replies after cancellation", async () => {
  await ask();
  const pending = Promise.withResolvers<Response>();
  const send = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ kind: "clarify", message: "Which age range?" }),
    )
    .mockReturnValueOnce(pending.promise);
  vi.stubGlobal("fetch", send);
  fireEvent.click(button("Search with Gemma"));
  const answer = await screen.findByLabelText("Your answer");
  fireEvent.change(answer, { target: { value: "over 65" } });
  fireEvent.click(button("Continue search"));
  fireEvent.click(button("Cancel search"));
  await act(async () => pending.resolve(responseDraft()));
  expect(send.mock.calls[1]![1].signal.aborted).toBe(true);
  expect(button("Refresh roster")).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(0);
});
it("carries a resolved window into the next age clarification", async () => {
  await ask();
  const question = "Older patients with diabetes and no recent HbA1c";
  fireEvent.change(screen.getByLabelText("Your question"), {
    target: { value: question },
  });
  const send = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ kind: "clarify", message: "Which period?" }),
    )
    .mockResolvedValueOnce(
      Response.json({
        kind: "clarify",
        message: "Which age?",
        retainAnswer: true,
      }),
    )
    .mockResolvedValueOnce(responseDraft());
  vi.stubGlobal("fetch", send);
  fireEvent.click(button("Search with Gemma"));
  fireEvent.change(await screen.findByLabelText("Your answer"), {
    target: { value: "six months" },
  });
  fireEvent.click(button("Continue search"));
  await screen.findByText("Which age?");
  expect(screen.getByText(/six months/)).toBeDefined();
  fireEvent.change(screen.getByLabelText("Your answer"), {
    target: { value: "65+" },
  });
  fireEvent.click(button("Continue search"));
  await screen.findByText("Search summary");
  expect(JSON.parse(send.mock.calls[2]![1].body)).toEqual({
    question,
    previousAnswer: "six months",
    answer: "65+",
  });
});
it("does not suggest Product A for an unsupported vaccine", async () => {
  await ask();
  fireEvent.change(screen.getByLabelText("Your question"), {
    target: { value: "Who received Vaccine B?" },
  });
  vi.stubGlobal("fetch", async () =>
    Response.json({
      kind: "unsupported",
      message: "Only Vaccine A is supported.",
    }),
  );
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText("Only Vaccine A is supported.");
  expect(screen.queryByText("Review Product A order criteria")).toBeNull();
});

it("shows omitted filters before results and defaults to matching patients only", async () => {
  await ask();
  const question = "Patients under 35 with diabetes and asthma";
  fireEvent.change(screen.getByLabelText("Your question"), {
    target: { value: question },
  });
  const query = {
    ...presets[0]!.query,
    population: { all: [{ kind: "age", max: 34 }] },
  };
  const provenance = {
    kind: "gemma",
    templateId: "conditionOver65",
    revision: 1,
    edited: true,
  };
  vi.stubGlobal("fetch", async () =>
    Response.json({ kind: "draft", omitted: ["asthma"], query, provenance }),
  );
  const pending = Promise.withResolvers<unknown>();
  runQuery.mockReturnValueOnce(pending.promise);
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText("Running query");
  expect(screen.getByText(/Not applied/i).parentElement!.textContent).toContain(
    "asthma",
  );
  expect(screen.getByText(/under 35/i, { selector: "li" })).toBeDefined();
  expect(screen.queryByText(/out of date/i)).toBeNull();
  expect(runQuery.mock.calls[0]![0]).toEqual(query);
  await act(async () =>
    pending.resolve({
      ...gaps,
      query,
      provenance,
      rows: [{ ...row, status: "match" }, gaps.rows[1], gaps.rows[2]],
    }),
  );
  expect(button("Matches 1").getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("Preliminary")).toBeNull();
  expect(screen.getByText(/Not applied/i)).toBeDefined();
  fireEvent.click(button("Edit filters"));
  expect(screen.getByLabelText("Max age")).toBeDefined();
  expect(runQuery).toHaveBeenCalledTimes(1);
});
it("retries a failed automatic search without calling the model again", async () => {
  await ask();
  const send = vi.fn().mockResolvedValueOnce(responseDraft());
  vi.stubGlobal("fetch", send);
  runQuery.mockRejectedValueOnce(new Error("Connection lost"));
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText("Search incomplete");
  fireEvent.click(button("Retry"));
  await screen.findByText("Search complete.");
  expect(send).toHaveBeenCalledTimes(1);
  expect(runQuery.mock.calls[1]![0]).toEqual(runQuery.mock.calls[0]![0]);
});

it("opens on Ask Gemma without loading the roster and lists saved searches before events", async () => {
  await ask();
  const menu = screen.getByRole("group", {
    name: "Choose a question",
  }).textContent!;
  expect(menu.indexOf("Ask Gemma")).toBeLessThan(
    menu.indexOf("Saved searches"),
  );
  expect(menu.indexOf("Build your own")).toBeLessThan(
    menu.indexOf("Simulate an event"),
  );
  expect(screen.queryByText("Patient roster")).toBeNull();
});
it("keeps the pending question active when refocusing Ask Gemma", async () => {
  await ask();
  const pending = Promise.withResolvers<Response>();
  const send = vi
    .fn()
    .mockResolvedValueOnce(responseDraft())
    .mockReturnValueOnce(pending.promise);
  vi.stubGlobal("fetch", send);
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText("Search complete.");
  fireEvent.click(button("Edit question"));
  fireEvent.click(button("Search with Gemma"));
  fireEvent.click(button("Ask Gemma"));
  expect(send.mock.calls[1]![1].signal.aborted).toBe(false);
  await act(async () => pending.resolve(responseDraft()));
  await screen.findByText("Search complete.");
  expect(runQuery).toHaveBeenCalledTimes(2);
});
it("reopens a saved builder query after reload without automatically executing it", async () => {
  try {
    await ask();
    fireEvent.click(button("Build your own"));
    select("Preset", "hba1cGap");
    fireEvent.click(button("Save search"));
    fireEvent.change(screen.getByLabelText("Search name"), {
      target: { value: "Saved lab review" },
    });
    fireEvent.click(button("Save"));
    cleanup();
    await ask();
    fireEvent.click(button("Saved lab review"));
    expect(screen.getByLabelText(/Lookback/)).toBeDefined();
    expect(runQuery).not.toHaveBeenCalled();
  } finally {
    window.localStorage.clear();
  }
});

it.each([
  ["fallback", /couldn.t interpret/i],
  ["adjusted", /disagreed/i],
] as const)(
  "warns about a %s interpretation while running automatically",
  async (review, message) => {
    await ask();
    vi.stubGlobal("fetch", async () =>
      Response.json({ ...(await responseDraft().json()), review }),
    );
    fireEvent.click(button("Search with Gemma"));
    await screen.findByText("Search complete.");
    const warning = screen.getByText(message).closest('[role="alert"]');
    expect(warning?.textContent).toMatch(/check the filters/i);
    expect(runQuery).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/AI can make mistakes/i)).toBeDefined();
  },
);

it("warns that an undated A1c search uses all available history and runs once", async () => {
  await ask();
  const query = {
    ...presets[0]!.query,
    population: { all: [{ kind: "age", min: 41 }] },
    criteria: {
      all: [{ kind: "observation", set: "hba1c.v1", expect: "noRecord" }],
    },
  };
  vi.stubGlobal("fetch", async () =>
    Response.json({
      kind: "draft",
      query,
      provenance: {
        kind: "gemma",
        templateId: "hba1cGap",
        revision: 1,
        edited: true,
      },
    }),
  );
  fireEvent.click(button("Search with Gemma"));
  await screen.findByText("Search complete.");
  expect(
    screen.getByText(/all available history/i).closest('[role="alert"]'),
  ).toBeTruthy();
  expect(runQuery).toHaveBeenCalledTimes(1);
  expect(runQuery.mock.calls[0]![0]).toEqual(query);
});
