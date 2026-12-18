import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { querySchema } from "@fhirwatch/domain";
import { provenanceSchema, type Catalog } from "./run-contract";
import type { Draft } from "./editor";
import "./ask-gemma.css";

const example =
  "Show me diabetic patients between 50 and 70 who haven't had an A1c test in nine months";

export type Interpretation = {
  question: string;
  answers: string[];
  omitted: string[];
  review: "fallback" | "adjusted" | undefined;
};

export function AskGemma({
  initialQuestion = "",
  catalog,
  apply,
  close,
  recall,
}: {
  catalog: Catalog;
  initialQuestion?: string;
  apply: (d: Draft, interpretation: Interpretation) => void;
  close: () => void;
  recall: () => void;
}) {
  const [question, setQuestion] = useState(initialQuestion);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [clarification, setClarification] = useState("");
  const [previousAnswer, setPreviousAnswer] = useState("");
  const [answer, setAnswer] = useState("");
  const [unsupported, setUnsupported] = useState(false);
  const tooLong = question.length > 500;
  const answerTooLong = answer.length > 160;
  const disabled =
    busy ||
    tooLong ||
    !question.trim() ||
    (!!clarification && (answerTooLong || !answer.trim()));
  const active = useRef<AbortController | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const answerField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    field.current?.focus({ preventScroll: !initialQuestion });
    return () => active.current?.abort();
  }, [initialQuestion]);
  useEffect(() => {
    if (clarification && !busy) answerField.current?.focus();
  }, [clarification, busy]);

  function editQuestion(value: string) {
    setQuestion(value);
    setAnswer("");
    setPreviousAnswer("");
    setClarification("");
    setMessage("");
    setUnsupported(false);
  }

  async function draft() {
    if (disabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setMessage("");
    setUnsupported(false);
    setBusy(true);
    try {
      const res = await fetch("/api/drafts", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: question.trim(),
          ...(previousAnswer ? { previousAnswer } : {}),
          ...(clarification ? { answer: answer.trim() } : {}),
        }),
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(35000),
        ]),
      });
      if (!res.ok) throw new Error();
      const result = await res.json();
      if (controller.signal.aborted) return;
      const explanation =
        typeof result.message === "string" ? result.message.trim() : "";
      if (result.kind === "clarify") {
        if (result.retainAnswer === true && answer.trim() && !previousAnswer) {
          setPreviousAnswer(answer.trim());
          setAnswer("");
        }
        setClarification(
          explanation ||
            "Add more detail. Try an exact age range, product or time period.",
        );
        return;
      }
      if (result.kind === "unsupported") {
        setUnsupported(true);
        setMessage(
          explanation ||
            "We cannot draft that search. Try one of the six questions or build your own.",
        );
        return;
      }
      const provenance = provenanceSchema.parse(result.provenance);
      if (
        result.kind !== "draft" ||
        provenance.kind !== "gemma" ||
        !catalog.presets.some((p) => p.id === provenance.templateId)
      )
        throw new Error();
      const query = querySchema(
        catalog.dataset.asOf,
        catalog.dataset.historyStart,
        true,
      ).parse(result.query);
      const omitted = z
        .array(z.string().trim().min(1).max(160))
        .max(50)
        .default([])
        .parse(result.omitted);
      apply(
        { query, provenance },
        {
          question: question.trim(),
          answers: [previousAnswer, answer.trim()].filter(Boolean),
          omitted,
          review: z
            .enum(["fallback", "adjusted"])
            .optional()
            .parse(result.review),
        },
      );
    } catch {
      if (!controller.signal.aborted)
        setMessage(
          "Local search is unavailable. Try again or go back to your search.",
        );
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <form
      className="card gemma"
      onSubmit={(e) => {
        e.preventDefault();
        void draft();
      }}
    >
      <h2>Ask Gemma</h2>
      <p>
        Describe the patients you want to find. Gemma will build a query and
        search the local synthetic records automatically.
      </p>
      <label>
        Your question
        <textarea
          placeholder="Find patients under 35 with diabetes"
          aria-invalid={tooLong}
          aria-describedby="draft-status"
          ref={field}
          value={question}
          disabled={busy}
          rows={3}
          onChange={(e) => editQuestion(e.target.value)}
        />
      </label>
      {clarification ? (
        <div className="clarification">
          {previousAnswer && <p>Time window: {previousAnswer}</p>}
          <p id="draft-clarification">{clarification}</p>
          <label>
            Your answer
            <textarea
              ref={answerField}
              rows={2}
              disabled={busy}
              value={answer}
              aria-invalid={answerTooLong}
              aria-describedby="draft-clarification draft-status"
              onChange={(e) => {
                setAnswer(e.target.value);
                setMessage("");
                setUnsupported(false);
              }}
            />
          </label>
        </div>
      ) : (
        <button
          type="button"
          className="example"
          disabled={busy}
          onClick={() => {
            editQuestion(example);
            field.current?.focus();
          }}
        >
          Try “{example}”
        </button>
      )}
      <p id="draft-status" role="status">
        {tooLong
          ? "Shorten your question to 500 characters or fewer."
          : answerTooLong
            ? "Shorten your answer to 160 characters or fewer."
            : busy
              ? "Building your query…"
              : message}
      </p>
      {unsupported &&
        /\b(lots?|product a|dispensed)\b/i.test(question + " " + answer) && (
          <div>
            Orders cannot establish who received a specific lot.{" "}
            <button type="button" className="text-button" onClick={recall}>
              Review Product A order criteria
            </button>
          </div>
        )}
      <div className="search-actions">
        <button type="submit" className="run" disabled={disabled}>
          {clarification ? "Continue search" : "Search with Gemma"}
        </button>
        <button type="button" className="text-button" onClick={close}>
          {busy ? "Cancel search" : "Back to search"}
        </button>
      </div>
    </form>
  );
}
