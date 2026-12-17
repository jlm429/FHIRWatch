import { useRef, useState } from "react";
import { querySchema, type Query } from "@fhirwatch/domain";
import { z } from "zod";
import type { Catalog } from "./run-client";
import "./saved-searches.css";

const defaults = [
  "roster",
  "hba1cGap",
  "prevalence",
  "conditionOver65",
  "orderOver65",
] as const;
type DefaultId = (typeof defaults)[number];
const nameLimit = 60;
const searchName = z.string().trim().min(1).max(nameLimit);
type Entry = { name: string; query: Query };
type Searches = { hidden: DefaultId[]; custom: Entry[] };

function hasName(entries: Entry[], name: string) {
  return entries.some(
    (entry) => entry.name.toLowerCase() === name.toLowerCase(),
  );
}

function read(key: string, catalog: Catalog): Searches {
  const { dataset, gap } = catalog;
  const searches: Searches = { hidden: [], custom: [] };
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return searches;
    const data = z
      .object({
        hidden: z.array(z.unknown()).catch([]),
        custom: z.array(z.unknown()).catch([]),
      })
      .parse(JSON.parse(raw));
    searches.hidden = defaults.filter((id) => data.hidden.includes(id));
    const entry = z.strictObject({
      name: searchName,
      query: querySchema(dataset.asOf, dataset.historyStart, gap),
    });
    const names = new Set<string>();
    for (const value of data.custom) {
      const parsed = entry.safeParse(value);
      if (!parsed.success) continue;
      const name = parsed.data.name.toLowerCase();
      if (names.has(name)) continue;
      names.add(name);
      searches.custom.push(parsed.data);
    }
  } catch {
    // Private browsing and malformed storage must leave the defaults available.
  }
  return searches;
}

export function useSavedSearches(catalog: Catalog) {
  const key = `fhirwatch:saved-searches:v1:${catalog.dataset.digest}`;
  const [searches, setSearches] = useState(() => read(key, catalog));
  const [managing, setManaging] = useState(false);
  const [temporary, setTemporary] = useState(false);
  function update(next: Searches) {
    setSearches(next);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }
  return {
    ...searches,
    managing,
    setManaging,
    temporary,
    visible: defaults.filter((id) => !searches.hidden.includes(id)),
    hide: (id: DefaultId) =>
      update({ ...searches, hidden: [...searches.hidden, id] }),
    restore: () => update({ ...searches, hidden: [] }),
    remove: (name: string) =>
      update({
        ...searches,
        custom: searches.custom.filter((entry) => entry.name !== name),
      }),
    add: (entry: Entry) =>
      update({ ...searches, custom: [...searches.custom, entry] }),
  };
}

export function SaveSearch({
  saved,
  query,
}: {
  saved: ReturnType<typeof useSavedSearches>;
  query: Query;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [lastSaved, setLastSaved] = useState<Entry>();
  const name = value.trim();
  const duplicate = hasName(saved.custom, name);
  const invalid = !searchName.safeParse(name).success || duplicate;
  function close() {
    setEditing(false);
    setValue("");
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function save() {
    if (invalid) return;
    const entry = { name, query };
    saved.add(entry);
    setLastSaved(entry);
    close();
  }
  if (!editing)
    return (
      <div className="save-search">
        <button
          type="button"
          ref={trigger}
          className="text-button"
          onClick={() => setEditing(true)}
        >
          Save search
        </button>
        {lastSaved &&
          saved.custom.includes(lastSaved) &&
          JSON.stringify(lastSaved.query) === JSON.stringify(query) && (
            <span role="status">
              {saved.temporary ? "Available until reload" : "Saved"} as “
              {lastSaved.name}”
            </span>
          )}
      </div>
    );
  return (
    <div className="save-search">
      <label>
        Search name
        <input
          autoFocus
          maxLength={nameLimit}
          value={value}
          autoComplete="off"
          aria-invalid={duplicate}
          aria-describedby="search-name-hint"
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") close();
            if (event.key === "Enter") {
              event.preventDefault();
              save();
            }
          }}
        />
      </label>
      <button type="button" disabled={invalid} onClick={save}>
        Save
      </button>
      <button type="button" className="text-button" onClick={close}>
        Cancel
      </button>
      <p id="search-name-hint" aria-live="polite">
        {duplicate
          ? "Choose a different name. This one is already in use."
          : "Stored in this browser. Leave out patient details."}
      </p>
    </div>
  );
}
