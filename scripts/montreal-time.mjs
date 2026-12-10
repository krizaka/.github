// Montréal time for the text the founder reads (HNE in winter, HAE in summer), from the America/Toronto zone.
const ZONE = "America/Toronto";
const ABBREVIATIONS = { EST: "HNE", EDT: "HAE" };

/** "2026-10-30 08:00 HAE" for a date or an ISO string; the machine-readable data keeps UTC. */
export function montrealTime(when) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", timeZoneName: "short" })
      .formatToParts(new Date(when))
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute} ${ABBREVIATIONS[parts.timeZoneName] ?? parts.timeZoneName}`;
}
