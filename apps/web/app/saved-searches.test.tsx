/* @vitest-environment jsdom */
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { gapQuery } from "@fhirwatch/domain";
import { SaveSearch, useSavedSearches } from "./saved-searches";
import { Questions } from "./editor";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const catalog = {
  dataset: {
    digest: "a".repeat(64),
    revision: "curated.v1",
    asOf: "2026-01-01",
    patients: 12,
    historyStart: "2024-01-01",
  },
  terminologyDigest: "b".repeat(64),
  gap: true,
  presets: [],
};
const query = gapQuery(catalog.dataset.asOf, 6);
const open = vi.fn();
const submit = vi.fn();
function Workspace({ digest = catalog.dataset.digest, draft = query } = {}) {
  const saved = useSavedSearches({
    ...catalog,
    dataset: { ...catalog.dataset, digest },
  });
  return (
    <>
      <Questions
        selected="roster"
        ask={vi.fn()}
        asking={false}
        choose={vi.fn()}
        advanced={false}
        running={false}
        build={vi.fn()}
        saved={saved}
        openSaved={open}
      />
      <form onSubmit={submit}>
        <SaveSearch saved={saved} query={draft} />
        <button>Run</button>
      </form>
    </>
  );
}
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
function nameSearch(value: string) {
  click("Save search");
  const input = screen.getByLabelText("Search name");
  fireEvent.change(input, { target: { value } });
  return input;
}

it("puts Ask Gemma before saved searches and simulations after the builder", () => {
  render(<Workspace />);
  const actions = screen
    .getAllByRole("button")
    .map((button) => button.textContent);
  expect(actions[0]).toBe("Ask Gemma");
  expect(actions.indexOf("All patients")).toBeLessThan(
    actions.indexOf("Build your own"),
  );
  expect(actions.indexOf("Build your own")).toBeLessThan(
    actions.indexOf("Medication recall"),
  );
  expect(screen.getByRole("heading", { name: "Saved searches" })).toBeDefined();
});

it("reopens just the named query on this dataset without submitting the enclosing form", () => {
  const first = render(<Workspace />);
  const input = nameSearch("  Six months  ");
  expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(false);
  expect(screen.getByRole("status").textContent).toContain("Six months");
  first.rerender(<Workspace draft={gapQuery(catalog.dataset.asOf, 12)} />);
  expect(screen.queryByRole("status")).toBeNull();
  expect(submit).not.toHaveBeenCalled();
  const key = window.localStorage.key(0)!;
  expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual({
    hidden: [],
    custom: [{ name: "Six months", query }],
  });
  first.unmount();
  const other = render(<Workspace digest={"c".repeat(64)} />);
  expect(screen.queryByText("Six months")).toBeNull();
  other.unmount();
  render(<Workspace />);
  click("Six months");
  expect(open).toHaveBeenCalledWith(query, "Six months");
});

it("keeps custom searches when restoring hidden defaults and removes custom searches permanently", () => {
  const first = render(<Workspace />);
  nameSearch("My search");
  click("Save");
  expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  click("Manage");
  click("Remove All patients");
  click("Done");
  first.unmount();
  const next = render(<Workspace />);
  expect(screen.queryByText("All patients")).toBeNull();
  click("Manage");
  click("Restore defaults");
  expect(button("All patients")).toBeDefined();
  click("Remove My search");
  next.unmount();
  render(<Workspace />);
  expect(screen.queryByText("My search")).toBeNull();
  expect(button("All patients")).toBeDefined();
});

it("rejects blank and duplicate names without replacing a query", () => {
  render(<Workspace />);
  nameSearch("   ");
  expect(button("Save").hasAttribute("disabled")).toBe(true);
  click("Cancel");
  nameSearch("Gap");
  click("Save");
  const input = nameSearch(" gap ");
  expect(button("Save").hasAttribute("disabled")).toBe(true);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(screen.queryByLabelText("Search name")).toBeNull();
  expect(button("Gap")).toBeDefined();
});

it("ignores untrusted entries including queries outside the snapshot history", () => {
  const first = render(<Workspace />);
  nameSearch("Valid");
  click("Save");
  first.unmount();
  const key = window.localStorage.key(0)!;
  window.localStorage.setItem(
    key,
    JSON.stringify({
      hidden: ["outbreak"],
      custom: [
        { name: "Valid", query },
        { name: "Invalid", query: gapQuery(catalog.dataset.asOf, 36) },
        { name: "Unexpected", query: { ...query, prompt: "extra" } },
        null,
      ],
    }),
  );
  render(<Workspace />);
  expect(button("Valid")).toBeDefined();
  expect(button("Disease outbreak")).toBeDefined();
  expect(screen.queryByText("Invalid")).toBeNull();
  expect(screen.queryByText("Unexpected")).toBeNull();
});

it("recovers from unreadable storage and reports when changes are temporary", () => {
  vi.spyOn(Storage.prototype, "getItem").mockReturnValue("{");
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Quota exceeded");
  });
  render(<Workspace />);
  nameSearch("Temporary");
  click("Save");
  expect(button("Temporary")).toBeDefined();
  expect(screen.getByRole("alert").textContent).toMatch(/reload/i);
});
