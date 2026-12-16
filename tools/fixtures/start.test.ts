import { afterEach, expect, it, vi } from "vitest";
import { run } from "./start";
import { seed } from "./loader";
import { getMetadata } from "./transport";

vi.mock("./loader", () => ({ seed: vi.fn() }));
vi.mock("./transport", () => ({ getMetadata: vi.fn() }));
const metadata = { resourceType: "CapabilityStatement", fhirVersion: "4.0.1" };
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});
it("waits for startup and seeds once", async () => {
  vi.useFakeTimers();
  vi.mocked(getMetadata)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(metadata);
  const pending = run();
  await vi.advanceTimersByTimeAsync(2000);
  expect(await pending).toBe(0);
  expect(seed).toHaveBeenCalledOnce();
});
it("gives up on an unreachable hospital", async () => {
  vi.useFakeTimers();
  vi.mocked(getMetadata).mockRejectedValue(new Error());
  const pending = run();
  await vi.runAllTimersAsync();
  expect(await pending).toBe(1);
  expect(seed).not.toHaveBeenCalled();
});
it("refuses the wrong FHIR version before writing", async () => {
  vi.mocked(getMetadata).mockResolvedValue({
    ...metadata,
    fhirVersion: "5.0.0",
  });
  expect(await run()).toBe(1);
  expect(seed).not.toHaveBeenCalled();
});
it("redacts a loader failure and never blindly retries a write", async () => {
  vi.mocked(getMetadata).mockResolvedValue(metadata);
  vi.mocked(seed).mockRejectedValue(new Error("raw response"));
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await run()).toBe(1);
  expect(seed).toHaveBeenCalledOnce();
  expect(err).toHaveBeenCalledOnce();
  expect(JSON.stringify(err.mock.calls)).not.toContain("raw response");
});
