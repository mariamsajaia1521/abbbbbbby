export interface CalendarEventSpec {
  uid: string;
  date: string; // YYYY-MM-DD
  summary: string;
  description: string;
  location?: string;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function formatUtcStamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    date.getUTCFullYear() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    "T" +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z"
  );
}

export function buildIcsContent(spec: CalendarEventSpec, now = new Date()): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(spec.date);
  if (!match) {
    throw new Error("USER:კალენდარში დასამატებლად საჭიროა ზუსტი თარიღი.");
  }
  const ymd = `${match[1]}${match[2]}${match[3]}`;
  const dtStart = `${ymd}T100000`;
  const dtEnd = `${ymd}T103000`;
  const stamp = formatUtcStamp(now);
  const safeUid =
    spec.uid.replace(/[^a-zA-Z0-9_.-]/g, "") || `petlog-${Date.now()}`;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PetLog//Pet Health Calendar//KA",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${safeUid}@petlog.app`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${escapeIcsText(spec.summary)}`,
    `DESCRIPTION:${escapeIcsText(spec.description)}`,
    ...(spec.location ? [`LOCATION:${escapeIcsText(spec.location)}`] : []),
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(spec.summary)}`,
    "TRIGGER:-P1D",
    "END:VALARM",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(spec.summary)}`,
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  return `${lines.join("\r\n")}\r\n`;
}
