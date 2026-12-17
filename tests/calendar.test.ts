import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIcsContent } from "../src/ics.ts";
import { addDays, ageMonths, countdown, daysUntil } from "../src/dates.ts";

test("dates helpers safely handle invalid strings and compute day intervals accurately", () => {
  assert.equal(addDays("2026-01-31", 30), "2026-03-02");
  assert.equal(addDays("invalid", 30), "");
  assert.equal(ageMonths("not-a-date"), 0);
  assert.equal(daysUntil("bad-date", "2026-01-01"), 0);
  assert.equal(countdown("bad-date").label, "თარიღი უცნობია");
});

test("buildIcsContent escapes special iCalendar characters and includes dual VALARM reminders", () => {
  const ics = buildIcsContent(
    {
      uid: "vax 123/test",
      date: "2026-06-15",
      summary: "მაქსი — აცრა: Rabies; ფილიალი, №1",
      description: "პირველი ხაზი\nმეორე ხაზი, ტესტი\\ბექსლეში",
      location: "ვეტჰაუსი, თბილისი",
    },
    new Date("2026-06-01T10:00:00Z"),
  );

  assert.ok(ics.includes("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.includes("DTSTART:20260615T100000\r\n"));
  assert.ok(ics.includes("DTEND:20260615T103000\r\n"));
  assert.ok(ics.includes("SUMMARY:მაქსი — აცრა: Rabies\\; ფილიალი\\, №1\r\n"));
  assert.ok(ics.includes("DESCRIPTION:პირველი ხაზი\\nმეორე ხაზი\\, ტესტი\\\\ბექსლეში\r\n"));
  assert.ok(ics.includes("TRIGGER:-P1D\r\n"));
  assert.ok(ics.includes("TRIGGER:-PT1H\r\n"));
  assert.throws(() =>
    buildIcsContent({
      uid: "bad",
      date: "invalid",
      summary: "test",
      description: "desc",
    }),
  );
});
