import { supportsHospital } from "@fhirwatch/domain";
import { profile } from "../../../../tools/fixtures/profile";
import { verify } from "../../../../tools/fixtures/snapshot";
import { getMetadata } from "../../../../tools/fixtures/transport";
const headers = { "Cache-Control": "no-store" };
export function localRequest(request: Request) {
  const host = request.headers.get("host") ?? "";
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  return (
    /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) &&
    (!origin || origin === "http://" + host) &&
    (!site || site === "same-origin" || site === "none")
  );
}

export async function checkSource(request: Request, includeCatalog: boolean) {
  if (!localRequest(request))
    return Response.json({ ready: false }, { status: 403, headers });
  try {
    if (
      (process.env.FHIR_BASE_URL ?? "http://hapi:8080/fhir") !==
      "http://hapi:8080/fhir"
    )
      throw new Error("Unsupported FHIR source");
    const { summary, resources, catalog } = profile();
    const metadata = await getMetadata();
    if (
      !supportsHospital(metadata, [
        "Patient",
        "Medication",
        "Condition",
        "Observation",
        "MedicationRequest",
        "Immunization",
      ])
    )
      throw new Error("Unsupported capabilities");
    await verify(resources);
    return Response.json(
      {
        ready: true,
        dataset: summary,
        ...(includeCatalog
          ? {
              ...catalog,
              gemmaEnabled:
                process.env.FHIRWATCH_GEMMA === "1" &&
                catalog.presets.length > 0,
            }
          : {}),
      },
      { headers },
    );
  } catch {
    return Response.json({ ready: false }, { status: 503, headers });
  }
}
