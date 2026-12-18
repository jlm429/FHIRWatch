import { searchScope } from "./scope";
import { format, instructions } from "./prompt";
import { compileDraft, expandShorthand } from "@fhirwatch/domain";
import { z } from "zod";
import { profile } from "../../../../../tools/fixtures/profile";
import { localRequest } from "../source";
import { readJson } from "../read-json";

const headers = { "Cache-Control": "no-store" };
const inputSchema = z.strictObject({
  question: z.string().trim().min(1).max(500),
  previousAnswer: z.string().trim().min(1).max(160).optional(),
  answer: z.string().trim().min(1).max(160).optional(),
});
const modelResponse = z.object({
  done: z.literal(true),
  done_reason: z.literal("stop").optional(),
  message: z.object({ role: z.literal("assistant"), content: z.string() }),
});
let active = false;

function reject(status: number, code: string) {
  return Response.json({ code }, { status, headers });
}

export async function POST(request: Request) {
  if (!localRequest(request) || !request.headers.get("origin"))
    return reject(403, "ORIGIN");
  if (process.env.FHIRWATCH_GEMMA !== "1") return reject(404, "DISABLED");
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") ?? "",
    )
  )
    return reject(415, "JSON_REQUIRED");
  if (active) return reject(429, "BUSY");
  active = true;
  try {
    const input = await readJson(
      request,
      4096,
      AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
    );
    if ("error" in input) return reject(input.error, "INVALID_JSON");
    const parsed = inputSchema.safeParse(input.data);
    if (!parsed.success) return reject(400, "INVALID_QUESTION");
    const { catalog, summary } = profile();
    if (!catalog.presets.length) return reject(404, "DISABLED");

    const signal = AbortSignal.any([
      request.signal,
      AbortSignal.timeout(30000),
    ]);
    const { question, answer, previousAnswer, omitted } = searchScope({
      question: expandShorthand(parsed.data.question),
      answer: parsed.data.answer && expandShorthand(parsed.data.answer),
      previousAnswer:
        parsed.data.previousAnswer &&
        expandShorthand(parsed.data.previousAnswer),
    });
    const content = [question, previousAnswer, answer]
      .filter(Boolean)
      .join("\nFollow-up answer: ");
    const response = await fetch("http://ollama:11434/api/chat", {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gemma3:4b-it-q4_K_M",
        stream: false,
        format,
        // Bound prompt processing memory inside the 4 GiB Ollama service.
        options: {
          temperature: 0,
          num_ctx: 2048,
          num_batch: 128,
          num_predict: 128,
        },
        messages: [
          {
            role: "system",
            content: instructions(
              catalog.presets,
              summary.historyStart,
              summary.asOf,
            ),
          },
          { role: "user", content },
        ],
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return reject(503, "UNAVAILABLE");
    }
    const body = await readJson(response, 16384, signal);
    if ("error" in body) return reject(503, "UNAVAILABLE");
    const model = modelResponse.parse(body.data);
    const prediction: unknown = JSON.parse(model.message.content);
    const result = compileDraft(
      question,
      prediction,
      summary,
      catalog.presets,
      answer,
      previousAnswer,
    );
    return Response.json(
      result.kind === "draft" && omitted.length
        ? { ...result, omitted: [...omitted, ...(result.omitted ?? [])] }
        : result,
      { headers },
    );
  } catch {
    return reject(503, "UNAVAILABLE");
  } finally {
    active = false;
  }
}
