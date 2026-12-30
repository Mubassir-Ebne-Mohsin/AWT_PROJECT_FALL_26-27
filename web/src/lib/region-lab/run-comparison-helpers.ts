export type RegionLabRunSide = "baseline" | "outage";

const REGION_LAB_REASON_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  REGION_SIDE_OR_REPETITION_UNAVAILABLE:
    "That scenario side or repetition was not recorded for one of the selected runs. Choose a recorded scenario side or enter another run that includes an outage side.",
  REGION_RESULT_NOT_COMPLETED:
    "Recorded results are only available after a simulation run completes.",
  REVISION_MISMATCH:
    "This experiment changed in another tab or session. Reload the latest revision before saving or running.",
  ACTIVE_RUN:
    "An experiment run is already active. Wait for it to finish or cancel it before making this change.",
  REQUEST_ID_REUSED:
    "That run request was already submitted. Reload to check the active run.",
  REGION_QUEUE_FULL:
    "The simulation queue is currently full. Wait a moment and try again.",
  EXTENSION_NOT_IMPLEMENTED:
    "That extension is not supported for execution in this build.",
});

const INTERNAL_CODE_RE = /^[A-Z][A-Z0-9_]{2,}$/;

function normalizeSides(availableSides: readonly string[] | undefined): RegionLabRunSide[] {
  if (!availableSides || availableSides.length === 0) return ["baseline"];
  const filtered: RegionLabRunSide[] = [];
  for (const s of availableSides) {
    if ((s === "baseline" || s === "outage") && !filtered.includes(s)) {
      filtered.push(s);
    }
  }
  return filtered.length > 0 ? filtered : ["baseline"];
}

export function defaultRightScenarioSide(
  availableSides: readonly string[] | undefined,
  leftSide: string,
): RegionLabRunSide {
  const sides = normalizeSides(availableSides);
  return sides.find((s) => s !== leftSide) ?? sides[0];
}

export function resolveRightScenarioSide(
  availableSides: readonly string[] | undefined,
  leftSide: string,
  currentRightSide: string,
  hasOtherRunId: boolean,
): RegionLabRunSide {
  if (hasOtherRunId) {
    return currentRightSide === "baseline" || currentRightSide === "outage"
      ? currentRightSide
      : "baseline";
  }
  const sides = normalizeSides(availableSides);
  if (sides.includes(currentRightSide as RegionLabRunSide)) {
    return currentRightSide as RegionLabRunSide;
  }
  return defaultRightScenarioSide(sides, leftSide);
}

function formatFieldIssues(details: unknown): string {
  if (!details || typeof details !== "object" || !("fields" in details)) return "";
  const rawFields = (details as { fields?: unknown }).fields;
  if (!Array.isArray(rawFields) || rawFields.length === 0) return "";
  const items: string[] = [];
  for (const entry of rawFields.slice(0, 3)) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as { path?: unknown; message?: unknown };
    const path = typeof rec.path === "string" ? rec.path.trim() : "";
    const msg = typeof rec.message === "string" ? rec.message.trim() : "";
    if (!msg) continue;
    items.push(path ? `${path}: ${msg}` : msg);
  }
  return items.join("; ");
}

export function formatRegionLabError(err: unknown): string {
  const details =
    err && typeof err === "object" && "details" in err
      ? (err as { details?: unknown }).details
      : undefined;
  const reason =
    details &&
    typeof details === "object" &&
    "reason" in details &&
    typeof (details as { reason?: unknown }).reason === "string"
      ? (details as { reason: string }).reason.trim()
      : "";
  const rawMessage = err instanceof Error ? err.message.trim() : "";

  if (reason && Object.hasOwn(REGION_LAB_REASON_MESSAGES, reason)) {
    return REGION_LAB_REASON_MESSAGES[reason];
  }
  if (rawMessage && Object.hasOwn(REGION_LAB_REASON_MESSAGES, rawMessage)) {
    return REGION_LAB_REASON_MESSAGES[rawMessage];
  }

  const fieldText = formatFieldIssues(details);
  if (rawMessage) {
    if (INTERNAL_CODE_RE.test(rawMessage)) {
      return fieldText
        ? `The request could not be completed for the current experiment or run state (${fieldText}).`
        : "The request could not be completed for the current experiment or run state.";
    }
    return fieldText ? `${rawMessage} (${fieldText})` : rawMessage;
  }

  if (fieldText) return fieldText;
  return "Request did not complete. Retry when ready.";
}
