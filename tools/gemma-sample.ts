// Build simulated provider responses from independent test expectations.
// Used only in tests, never as a fallback when inference fails.
const families: Record<string, string> = {
  conditionOver65: "diabetes",
  orderOver65: "productAOrders",
  recall: "productAOrders",
  prevalence: "diabetesPrevalence",
  hba1cGap: "missingHbA1c",
  outbreak: "missingVaccineA",
};
export function sample(
  id: string,
  values: {
    min?: number | undefined;
    max?: number | undefined;
    months?: number | undefined;
    groupBy?: string | undefined;
  } = {},
) {
  return {
    search: families[id] ?? id,
    ageMin: values.min ?? null,
    ageMax: values.max ?? null,
    lookbackMonths: values.months ?? null,
    groupBy: values.groupBy ?? null,
  };
}
