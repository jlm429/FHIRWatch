/* @vitest-environment jsdom */
import { afterEach, expect, it } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { rosterQuery } from "@fhirwatch/domain";
import { Results } from "./results";
import type { Result } from "./run-client";

afterEach(cleanup);
const asOf = "2026-01-01";
const makeRow = (
  id: string,
  status: Result["rows"][number]["status"],
  group: string,
  age: number | null = 30,
) => ({
  id,
  status,
  group,
  age,
  gender: null,
  reason: "Reason " + id,
  evidence: [
    { resource: "Patient/" + id, version: "1", detail: "Verified " + id },
  ],
});
const result: Result = {
  query: {
    ...rosterQuery(asOf),
    groupBy: "ageBand",
    criteria: { all: [{ kind: "condition", set: "diabetes.v1" }] },
  },
  runId: "run",
  engine: "test",
  queryDigest: "query",
  datasetDigest: "snapshot",
  terminologyDigest: "sets",
  eligible: 3,
  matched: 1,
  unknown: 1,
  uncertainEligibility: 1,
  elapsedMs: 12,
  interval: null,
  trace: [
    { resource: "Patient", pages: 1, records: 5 },
    { resource: "Condition", pages: 1, records: 3 },
  ],
  groups: [
    { label: "18-44", matched: 1, eligible: 2, unknown: 1 },
    { label: "unknown", matched: 0, eligible: 1, unknown: 0 },
  ],
  rows: [
    makeRow("A", "match", "18-44"),
    makeRow("B", "unclear", "18-44"),
    makeRow("C", "miss", "unknown", null),
    makeRow("D", "excluded", "18-44"),
    makeRow("E", "uncertainEligibility", "unknown", null),
  ],
};
function button(name: string | RegExp) {
  return screen.getByRole("button", { name });
}
function click(name: string | RegExp) {
  fireEvent.click(button(name));
}
function visibleIds() {
  return Array.from(
    document.querySelectorAll(".patient"),
    (node) => node.textContent,
  );
}
it("filters via chart and data buttons while preserving denominators and unknowns", () => {
  render(<Results result={result} stale={false} />);
  expect(visibleIds()).toEqual(["A", "B", "C"]);
  click(/Filter by 18-44/);
  expect(visibleIds()).toEqual(["A", "B"]);
  expect(screen.getByText(/1 of 3 eligible/)).toBeDefined();
  click("View as data");
  const table = screen.getByRole("table", { name: /Matches by age band/i });
  expect(within(table).getByText("50%")).toBeDefined();
  expect(
    within(table)
      .getByRole("button", { name: /Filter by 18-44/ })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  click(/Filter by unknown/i);
  expect(visibleIds()).toEqual(["C"]);
  click(/Clear unknown filter/i);
  expect(visibleIds()).toEqual(["A", "B", "C"]);
  click("View as chart");
  click(/^Matches/);
  expect(visibleIds()).toEqual(["A"]);
  click(/^Unclear/);
  expect(visibleIds()).toEqual(["B"]);
  click(/^Excluded/);
  expect(visibleIds()).toEqual(["D"]);
  click(/^Eligibility unclear/);
  expect(visibleIds()).toEqual(["E"]);
  click(/^All eligible/);
  expect(visibleIds()).toEqual(["A", "B", "C"]);
});
it("pages and sorts the roster and restores focus when closing evidence", () => {
  const rows = Array.from({ length: 12 }, (_, i) =>
    makeRow(
      "R" + String(i + 1).padStart(2, "0"),
      "roster",
      "all",
      i === 0 ? null : 40 - i,
    ),
  );
  const roster = {
    ...result,
    query: rosterQuery(asOf),
    eligible: 12,
    matched: 12,
    rows,
    groups: [],
    unknown: 0,
    uncertainEligibility: 0,
  };
  render(<Results result={roster} stale={false} />);
  expect(visibleIds()).toHaveLength(10);
  click("Next page");
  expect(visibleIds()).toEqual(["R11", "R12"]);
  click("Previous page");
  expect(visibleIds()[0]).toBe("R01");
  fireEvent.change(screen.getByLabelText("Sort patients"), {
    target: { value: "age" },
  });
  expect(visibleIds()[0]).toBe("R12");
  click(/Sort descending/);
  expect(visibleIds()[0]).toBe("R02");
  const inspect = button("Inspect R02");
  fireEvent.click(inspect);
  const drawer = screen.getByRole("dialog", { name: "Evidence for R02" });
  expect(within(drawer).getByText("Verified R02")).toBeDefined();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(inspect);
  click("Inspect R02");
  click("Close R02");
  expect(document.activeElement).toBe(inspect);
});
it("explains an empty denominator and provides a route back to the editor", () => {
  render(
    <Results
      result={{
        ...result,
        eligible: 0,
        matched: 0,
        unknown: 0,
        rows: result.rows.slice(-2),
        groups: [],
      }}
      stale={false}
    />,
  );
  expect(screen.getByText("No eligible patients")).toBeDefined();
  expect(screen.getByRole("link", { name: "Edit population" })).toBeDefined();
  expect(screen.queryByText(/NaN|Infinity/)).toBeNull();
  click(/^Eligibility unclear/);
  expect(visibleIds()).toEqual(["E"]);
});
it("keeps provenance visible and removes old drilldowns on edit", () => {
  const simulated: Result = {
    ...result,
    provenance: {
      kind: "simulation",
      templateId: "recall",
      edited: true,
      revision: 1,
    },
  };
  const { rerender } = render(<Results result={simulated} stale={false} />);
  expect(screen.getByText(/Simulation.*recall.*edited/i)).toBeDefined();
  click("Inspect A");
  rerender(<Results result={simulated} stale />);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("button", { name: /Filter by/ })).toBeNull();
});

it("closes the modal before restoring focus to its trigger", () => {
  render(<Results result={result} stale={false} />);
  const trigger = button("Inspect A");
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog") as HTMLDialogElement;
  const close = button("Close A");
  close.focus();
  let focusedWhileModal = false;
  dialog.close = () => dialog.removeAttribute("open");
  trigger.addEventListener("focus", () => {
    focusedWhileModal = dialog.hasAttribute("open");
  });
  fireEvent.click(close);
  expect(focusedWhileModal).toBe(false);
  expect(document.activeElement).toBe(trigger);
});

it("keeps zero matches, medication and vaccine scope explicit with return navigation", () => {
  const mixed: Result = {
    ...result,
    query: { ...result.query, groupBy: "administrativeGender" },
    matched: 0,
    trace: [
      ...result.trace,
      { resource: "MedicationRequest", pages: 2, records: 60 },
      { resource: "Immunization", pages: 1, records: 3 },
    ],
    groups: [
      { label: "missing", matched: 0, eligible: 1, unknown: 0 },
      { label: "unknown", matched: 0, eligible: 2, unknown: 1 },
    ],
    rows: result.rows.map((row, index) => ({
      ...row,
      group: index === 0 ? "missing" : "unknown",
      status: row.status === "match" ? "miss" : row.status,
    })),
  };
  render(<Results result={mixed} stale={false} />);
  expect(screen.getByRole("link", { name: "Edit criteria" })).toBeDefined();
  expect(screen.getByText(/0 of 3 eligible/)).toBeDefined();
  click(/Filter by missing/);
  expect(visibleIds()).toEqual(["A"]);
  click(/^Matches/);
  expect(screen.getByText("No patients in this selection.")).toBeDefined();
  click(/Filter by missing/);
  expect(visibleIds()).toEqual(["A", "B", "C"]);
  fireEvent.click(screen.getByText("Run details"));
  expect(screen.getByText(/Orders cannot establish/)).toBeDefined();
  expect(screen.getByText(/establish immunity/)).toBeDefined();
});

it("shows the order evidence boundary and makes matches and uncertainty easy to review", () => {
  render(
    <Results
      stale={false}
      result={{
        ...result,
        query: {
          ...result.query,
          criteria: {
            all: [{ kind: "medicationOrder", set: "product.v1", months: 6 }],
          },
        },
        provenance: {
          kind: "simulation",
          templateId: "recall",
          revision: 1,
          edited: true,
        },
      }}
    />,
  );
  expect(
    screen.getByText(/1 of 3 eligible patients have matching orders/),
  ).toBeDefined();
  expect(screen.getByText(/cannot confirm dispensing/)).toBeDefined();
  expect(screen.getByText(/2 Jul 2025 through 1 Jan 2026/)).toBeDefined();
  click("Review 1 match");
  expect(visibleIds()).toEqual(["A"]);
  click("Inspect 1 unclear case");
  expect(visibleIds()).toEqual(["B"]);
  click("Inspect B");
  expect(screen.getByText("Why is this person listed?")).toBeDefined();
});
