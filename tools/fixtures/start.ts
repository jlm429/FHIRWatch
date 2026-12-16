import { seed } from "./loader.ts";
import { profile } from "./profile.ts";
import { getMetadata } from "./transport.ts";

async function waitForHospital() {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const metadata = await getMetadata().catch(() => undefined);
    if (metadata)
      return (
        metadata.resourceType === "CapabilityStatement" &&
        metadata.fhirVersion === "4.0.1"
      );
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  return false;
}

export async function run() {
  console.log("Waiting for private FHIR R4 service.");
  if (!(await waitForHospital())) {
    console.error(
      "R4 unavailable. Check the hospital services and restart Compose.",
    );
    return 1;
  }
  try {
    const { resources, summary } = profile();
    console.log("Checking synthetic profile", summary.revision);
    await seed(resources);
    console.log(
      "Verified",
      summary.patients,
      "synthetic patients and all linked records.",
    );
    return 0;
  } catch {
    console.error(
      "Seed verification failed. Check the selected profile and hospital health. Preserve both volumes. Retry after an interruption or isolate mismatched data in a separate Compose project.",
    );
    return 1;
  }
}
if (import.meta.main) process.exitCode = await run();
