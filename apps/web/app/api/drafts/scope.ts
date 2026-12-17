// Split only recognizable, additive requirements. Never guess about a number,
// negation, OR, or the target of a time window. The full remaining request
// still has to pass the compiler with the exact model-supplied parameters.
const extra =
  /\b(?:(?:and|but) )?(?:with |having |who (?:have|has) |whose records show |and )((?:an? )?(?:recorded |completed )?(?:(?:immunization|vaccination|vaccine|lab|laboratory|test) (?:records?|results?)|vaccines?|vaccinations?|immunizations?|doses?|labs?|measurements?|asthma|hypertension|high blood pressure)(?: on file| on record)?)(?= *(?:[?.]?$|(?:and|but) (?:no|without|missing|with|who|have|has|diabetes|diabetic)\b))/gi;

export function searchScope(input: {
  question: string;
  answer?: string | undefined;
  previousAnswer?: string | undefined;
}) {
  const omitted: string[] = [];
  const text = [input.question, input.previousAnswer, input.answer].join(" ");
  if (
    !/\b(?:vaccine a|(?:hb)?a1c|diabetes|diabetics?|product a)\b/i.test(text) ||
    /\bor\b(?! (?:older|younger|above|below|over|under)\b)/i.test(text)
  ) {
    return { ...input, omitted };
  }
  const split = (part: string) =>
    part
      .replace(extra, (_, detail: string) => {
        omitted.push(detail);
        return "";
      })
      .replace(/\s+/g, " ")
      .replace(/\b(?:and|but) (?=(?:no|without|missing)\b)/gi, "")
      .trim();
  const question = split(input.question);
  const previousAnswer = input.previousAnswer && split(input.previousAnswer);
  const answer = input.answer && split(input.answer);
  if (!omitted.length || !question || answer === "" || previousAnswer === "")
    return { ...input, omitted: [] };
  return { question, previousAnswer, answer, omitted };
}
