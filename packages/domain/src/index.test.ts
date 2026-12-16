import { describe, expect, it } from "vitest";
import { supportsHospital } from "./index";

const searchable = { type: "Patient", interaction: [{ code: "search-type" }] };
const server = { mode: "server", resource: [searchable] };
const metadata = {
  resourceType: "CapabilityStatement",
  fhirVersion: "4.0.1",
  rest: [server],
};

describe("supportsHospital", () => {
  it("recognizes a server offering Patient search alongside other capabilities", () => {
    expect(
      supportsHospital({
        ...metadata,
        status: "active",
        rest: [
          { mode: "client" },
          {
            ...server,
            resource: [{ type: "Observation" }, searchable],
          },
        ],
      }),
    ).toBe(true);
  });

  it.each([
    null,
    { ...metadata, resourceType: "OperationOutcome" },
    { ...metadata, fhirVersion: "5.0.0" },
    { ...metadata, rest: [] },
    { ...metadata, rest: [null] },
    { ...metadata, rest: [{ ...server, mode: "client" }] },
    {
      ...metadata,
      rest: [
        {
          mode: "server",
          resource: [
            { type: "Patient", interaction: [{ code: "read" }] },
            { ...searchable, type: "Observation" },
          ],
        },
      ],
    },
    {
      ...metadata,
      rest: [{ mode: "server", resource: [{ type: "Patient" }] }],
    },
  ])(
    "rejects invalid metadata or missing server Patient search (%#)",
    (value) => {
      expect(supportsHospital(value)).toBe(false);
    },
  );
});
