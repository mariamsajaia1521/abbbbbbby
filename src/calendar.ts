import { addDays } from "./dates";
import { buildIcsContent, type CalendarEventSpec } from "./ics";
import type { Pet, Treatment, Vaccination } from "./types";

export { buildIcsContent, type CalendarEventSpec };

export function downloadIcsEvent(spec: CalendarEventSpec, fileSlug: string): void {
  const content = buildIcsContent(spec);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const safeSlug =
    fileSlug.replace(/[/\\:*?"<>|]/g, "").trim().replace(/\s+/g, "-") ||
    "petlog-reminder";
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeSlug}-${spec.date}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadVaccinationIcs(pet: Pet, vax: Vaccination): void {
  if (!vax.due_on) {
    throw new Error("USER:ამ აცრას შემდეგი თარიღი არ აქვს მითითებული.");
  }
  const details = [
    `მეგობარი: ${pet.name}`,
    `პროცედურა: ${vax.name}`,
    vax.manufacturer ? `პრეპარატი: ${vax.manufacturer}` : "",
    vax.veterinarian ? `ვეტერინარი: ${vax.veterinarian}` : "",
    vax.notes ? `შენიშვნა: ${vax.notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  downloadIcsEvent(
    {
      uid: `vax-${vax.id}-${vax.due_on}`,
      date: vax.due_on,
      summary: `${pet.name} — აცრა: ${vax.name}`,
      description: details,
      location: vax.clinic || undefined,
    },
    `${pet.name}-vaccine`,
  );
}

export function downloadTreatmentIcs(pet: Pet, treatment: Treatment): void {
  const targetDate =
    treatment.next_due_on ||
    (treatment.frequency_days && treatment.frequency_days > 0
      ? addDays(treatment.administered_on, treatment.frequency_days)
      : "");
  if (!targetDate) {
    throw new Error("USER:ამ პროცედურას შემდეგი თარიღი არ აქვს მითითებული.");
  }
  const kindLabel =
    treatment.kind === "parasite" ? "პარაზიტებისგან დაცვა" : "წამალი";
  const details = [
    `მეგობარი: ${pet.name}`,
    `ტიპი: ${kindLabel}${treatment.category ? ` · ${treatment.category}` : ""}`,
    `სახელწოდება: ${treatment.name}`,
    treatment.dosage ? `დოზა: ${treatment.dosage}` : "",
    treatment.notes ? `შენიშვნა: ${treatment.notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  downloadIcsEvent(
    {
      uid: `treatment-${treatment.id}-${targetDate}`,
      date: targetDate,
      summary: `${pet.name} — ${treatment.name}`,
      description: details,
    },
    `${pet.name}-treatment`,
  );
}
