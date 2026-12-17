// Pipe the resolved Compose JSON here. Never echo the service environment.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { services, networks } = JSON.parse(readFileSync(0, "utf8"));
assert.ok(services.ollama, "missing optional inference service");
assert.equal(services.web.environment.FHIRWATCH_GEMMA, "1");
assert.equal(networks.inference.internal, true);
assert.deepEqual(Object.keys(services.ollama.networks), ["inference"]);
assert.deepEqual(
  Object.keys(services)
    .filter((k) => Object.hasOwn(services[k].networks ?? {}, "inference"))
    .sort(),
  ["ollama", "web"],
);
assert.equal(services.ollama.ports?.length ?? 0, 0);
assert.equal(services.ollama.environment.OLLAMA_NO_CLOUD, "1");
assert.equal(services.ollama.volumes.length, 1);
assert.equal(services.ollama.volumes[0].target, "/root/.ollama/models");
assert.match(services.ollama.image, /@sha256:[a-f0-9]{64}$/);
console.log("Gemma isolation checks passed");
