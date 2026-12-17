import { useRef, useState, type FormEvent } from "react";
import {
  deleteRecord,
  removePhoto,
  saveMemory,
  saveTreatment,
  saveVaccination,
  saveVet,
} from "./api";
import { downloadTreatmentIcs, downloadVaccinationIcs } from "./calendar";
import {
  addDays,
  ageLabel,
  countdown,
  daysUntil,
  formatDate,
  today,
} from "./dates";
import { phoneHref } from "./domain";
import { errorMessage } from "./firebase";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  Camera,
  Heart,
  HeartPulse,
  MapPin,
  PawPrint,
  Pencil,
  Phone,
  Pill,
  Plus,
  QrCode,
  ShieldCheck,
  Syringe,
  Trash2,
  Upload,
} from "./components/icons";
import {
  Button,
  Dialog,
  EmptyState,
  ErrorNotice,
  Photo,
  SectionHead,
  useLocalPhoto,
} from "./components/UI";
import type {
  Memory,
  Page,
  Pet,
  PetData,
  Treatment,
  TreatmentKind,
  Vaccination,
  VetContact,
} from "./types";

export type Editor =
  | { kind: "vaccination"; item?: Vaccination }
  | { kind: "treatment"; item?: Treatment }
  | { kind: "vet"; item?: VetContact }
  | { kind: "memory"; item?: Memory };

type VaccinePreset = {
  id: string;
  species: "dog" | "cat" | "all";
  category: string;
  name: string;
  defaultManufacturer: string;
  manufacturerHint: string;
  intervalMonths: number;
};

const VACCINE_PRESETS: VaccinePreset[] = [
  {
    id: "puppy_dp",
    species: "dog",
    category: "საწყისი (ლეკვებისთვის)",
    name: "Nobivac Puppy DP (ჭირი და პარვოვირუსული ენტერიტი)",
    defaultManufacturer: "Nobivac Puppy DP (MSD)",
    manufacturerHint: "MSD Animal Health — Nobivac Puppy DP (4–6 კვირა)",
    intervalMonths: 1,
  },
  {
    id: "dhppi_l4",
    species: "dog",
    category: "ძირითადი კომპლექსური",
    name: "Nobivac DHPPi + L4 (ჭირი, ჰეპატიტი, პარვოვირუსი, პარაგრიპი, ლეპტოსპიროზი)",
    defaultManufacturer: "Nobivac DHPPi + L4",
    manufacturerHint: "Nobivac DHPPi + L4 / Eurican DAPPi-L",
    intervalMonths: 12,
  },
  {
    id: "vanguard_7",
    species: "dog",
    category: "ძირითადი კომპლექსური",
    name: "Vanguard Plus 5 L4 / Vanguard 7 (კომპლექსური)",
    defaultManufacturer: "Vanguard Plus 5 L4 (Zoetis)",
    manufacturerHint: "Zoetis — Vanguard Plus 5 L4 / Vanguard 7",
    intervalMonths: 12,
  },
  {
    id: "rabies_dog",
    species: "dog",
    category: "სავალდებულო აცრა",
    name: "ცოფის ვაქცინა — Rabies (Nobivac Rabies / Rabisin / Defensor 3)",
    defaultManufacturer: "Nobivac Rabies",
    manufacturerHint: "Nobivac Rabies / Rabisin / Defensor 3",
    intervalMonths: 12,
  },
  {
    id: "lepto_l4",
    species: "dog",
    category: "დამატებითი აცრა",
    name: "ლეპტოსპიროზი — Nobivac L4 (4 შტამი)",
    defaultManufacturer: "Nobivac L4",
    manufacturerHint: "Nobivac L4 / Vanguard L4",
    intervalMonths: 12,
  },
  {
    id: "kennel_cough",
    species: "dog",
    category: "დამატებითი აცრა",
    name: "ვოლიერის ხველა — Nobivac KC (Bordetella + Parainfluenza)",
    defaultManufacturer: "Nobivac KC",
    manufacturerHint: "Nobivac KC / Versican Plus Bb",
    intervalMonths: 12,
  },
  {
    id: "leishmania",
    species: "dog",
    category: "დამატებითი აცრა",
    name: "ლეიშმანიოზი — LetiFend / CaniLeish",
    defaultManufacturer: "LetiFend",
    manufacturerHint: "LetiFend / CaniLeish",
    intervalMonths: 12,
  },
  {
    id: "fvrcp_tricat",
    species: "cat",
    category: "ძირითადი კომპლექსური",
    name: "კომპლექსური FVRCP — Nobivac Tricat Trio / Felocell CVR",
    defaultManufacturer: "Nobivac Tricat Trio",
    manufacturerHint: "Nobivac Tricat Trio / Felocell CVR / Purevax RCP",
    intervalMonths: 12,
  },
  {
    id: "purevax_rcpch",
    species: "cat",
    category: "ძირითადი კომპლექსური",
    name: "კომპლექსური + ქლამიდიოზი — Purevax RCPCh",
    defaultManufacturer: "Purevax RCPCh",
    manufacturerHint: "Boehringer Ingelheim — Purevax RCPCh",
    intervalMonths: 12,
  },
  {
    id: "felv",
    species: "cat",
    category: "დამატებითი აცრა",
    name: "კატების ლეიკემია — Purevax FeLV / Nobivac FeLV",
    defaultManufacturer: "Purevax FeLV",
    manufacturerHint: "Purevax FeLV / Nobivac FeLV",
    intervalMonths: 12,
  },
  {
    id: "rabies_cat",
    species: "cat",
    category: "სავალდებულო აცრა",
    name: "ცოფის ვაქცინა — Rabies (Nobivac Rabies / Purevax Rabies)",
    defaultManufacturer: "Nobivac Rabies",
    manufacturerHint: "Nobivac Rabies / Purevax Rabies / Rabisin",
    intervalMonths: 12,
  },
  {
    id: "deworming",
    species: "all",
    category: "პროფილაქტიკა",
    name: "დეჰელმინთიზაცია — ჭიების დამუშავება (Drontal / Milbemax / Caniverm)",
    defaultManufacturer: "Milbemax / Drontal",
    manufacturerHint: "Drontal / Milbemax / Caniverm / Dehinel",
    intervalMonths: 3,
  },
  {
    id: "ectoparasite_3m",
    species: "all",
    category: "პროფილაქტიკა",
    name: "რწყილი და ტკიპა — 3-თვიანი დაცვა (Bravecto)",
    defaultManufacturer: "Bravecto (MSD)",
    manufacturerHint: "Bravecto (MSD Animal Health)",
    intervalMonths: 3,
  },
  {
    id: "ectoparasite_1m",
    species: "all",
    category: "პროფილაქტიკა",
    name: "რწყილი და ტკიპა — თვიური დაცვა (Simparica / NexGard / Stronghold)",
    defaultManufacturer: "Simparica / NexGard",
    manufacturerHint: "Simparica / NexGard / Stronghold",
    intervalMonths: 1,
  },
];

type TreatmentPreset = {
  id: string;
  kind: TreatmentKind;
  category: string;
  name: string;
  dosageHint: string;
  frequencyDays: number;
};

const TREATMENT_PRESETS: TreatmentPreset[] = [
  {
    id: "bravecto_90",
    kind: "parasite",
    category: "რწყილი და ტკიპა",
    name: "Bravecto (რწყილი და ტკიპა · 3-თვიანი)",
    dosageHint: "1 საღეჭი ტაბლეტი წონის მიხედვით",
    frequencyDays: 84,
  },
  {
    id: "simparica_30",
    kind: "parasite",
    category: "რწყილი და ტკიპა",
    name: "Simparica / NexGard (რწყილი და ტკიპა)",
    dosageHint: "1 ტაბლეტი თვეში ერთხელ",
    frequencyDays: 30,
  },
  {
    id: "deworming_90",
    kind: "parasite",
    category: "ჭიების დამუშავება",
    name: "Milbemax / Drontal / Caniverm",
    dosageHint: "1 ტაბლეტი 10 კგ-ზე (წონის მიხედვით)",
    frequencyDays: 90,
  },
  {
    id: "heartworm_30",
    kind: "parasite",
    category: "გულის ჭია და პარაზიტები",
    name: "Advocate / Stronghold / NexGard Spectra",
    dosageHint: "1 პიპეტი ან 1 ტაბლეტი",
    frequencyDays: 30,
  },
  {
    id: "daily_med",
    kind: "medication",
    category: "მკურნალობის კურსი",
    name: "დანიშნული წამალი / კურსი",
    dosageHint: "მაგ: 1/2 ტაბლეტი დღეში 2-ჯერ",
    frequencyDays: 1,
  },
  {
    id: "vitamin_30",
    kind: "medication",
    category: "ვიტამინი / დანამატი",
    name: "ომეგა-3 / სახსრების ან ბეწვის დანამატი",
    dosageHint: "მაგ: 1 კაფსულა საკვებთან ერთად",
    frequencyDays: 30,
  },
];

function addMonths(dateStr: string, months: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const target = new Date(Date.UTC(year, month + months, day));
  return target.toISOString().slice(0, 10);
}

export function VaccinationBadge({ due }: { due: string | null }) {
  if (!due)
    return <span className="badge neutral">შემდეგი თარიღი უცნობია</span>;
  const result = countdown(due);
  return <span className={`badge ${result.tone}`}>{result.label}</span>;
}
export function Overview({
  pet,
  data,
  displayName,
  go,
  edit,
}: {
  pet: Pet;
  data: PetData;
  displayName: string;
  go: (page: Page) => void;
  edit: (editor: Editor) => void;
}) {
  const due = [...data.vaccinations]
    .filter((item) => item.due_on)
    .sort((a, b) => a.due_on!.localeCompare(b.due_on!))[0];
  const dueTreatment = [...data.treatments]
    .filter((item) => item.next_due_on)
    .sort((a, b) => a.next_due_on!.localeCompare(b.next_due_on!))[0];
  const completed = data.walks.filter((walk) => walk.ended_at);
  const distance =
    completed.reduce((sum, walk) => sum + Number(walk.distance_m), 0) / 1000;
  const coins = completed.reduce((sum, walk) => sum + walk.paw_coins, 0);
  return (
    <>
      <SectionHead
        eyebrow="პატარა ჩვევები · დიდი სიყვარული"
        title={
          displayName
            ? `გამარჯობა, ${displayName}`
            : "მეტი ზრუნვა, მეტი ბედნიერი დღე."
        }
        description="შენი მეგობრის მთელი სამყარო, ერთი შეხედვით."
      >
        <span className="today-label">
          <CalendarDays size={17} />
          {formatDate(today(), true)}
        </span>
      </SectionHead>
      {data.petTag?.lost_mode && (
        <div className="overview-lost-strip" role="alert">
          <div className="overview-lost-copy">
            <AlertTriangle size={20} />
            <div>
              <strong>SOS · დაკარგვის რეჟიმი ჩართულია ({pet.name})</strong>
              <p>
                QR საყელოს დასკანერებისას მპოვნელი ხედავს საგანგებო გაფრთხილებასა
                და შენს ტელეფონის ნომერს.
              </p>
            </div>
          </div>
          <Button variant="secondary" onClick={() => go("profile")}>
            <QrCode size={16} />
            QR საყელოს მართვა
          </Button>
        </div>
      )}
      <div className="bento-grid">
        <section className="card pet-hero">
          <div className="pet-hero-copy">
            <span className="hero-kicker">ჩემი მეგობარი</span>
            <h2>{pet.name}</h2>
            <p>{pet.breed}</p>
            <p className="hero-pet-meta">
              {pet.species === "dog" ? "ძაღლი" : "კატა"} ·{" "}
              {ageLabel(pet.birth_date)} ·{" "}
              {pet.gender === "female" ? "მდედრი" : "მამრი"}
            </p>
            <div className="hero-actions-row">
              <button
                type="button"
                className="hero-link"
                onClick={() => go("profile")}
              >
                მეგობრის პროფილი
                <ArrowUpRight size={17} />
              </button>
              <button
                type="button"
                className="hero-qr-link"
                onClick={() => go("profile")}
                aria-label={`${pet.name} — დამცავი QR საყელო`}
              >
                <QrCode size={16} />
                {data.petTag?.active ? "QR საყელო აქტიურია" : "QR საყელოს დაყენება"}
              </button>
            </div>
          </div>
          <div className="hero-pet-photo">
            <Photo path={pet.photo_path} alt={pet.name} />
          </div>
        </section>
        <section className="card weight-card">
          <span className="card-icon warm">
            <HeartPulse size={21} />
          </span>
          <span className="card-overline">ბოლო შენახული წონა</span>
          <strong className="stat-value">
            {Number(pet.weight_kg).toLocaleString("ka-GE")}
            <small>კგ</small>
          </strong>
          <p>ყოველი პატარა ცვლილება მნიშვნელოვანია.</p>
          <button
            type="button"
            className="text-link"
            onClick={() => go("profile")}
          >
            პროფილის განახლება
            <ArrowRight size={15} />
          </button>
        </section>
        <section className="card care-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">ჯანმრთელობა უპირველესად</span>
              <h2>აცრები და პროფილაქტიკა</h2>
            </div>
            <button
              type="button"
              className="icon-button subtle-button"
              onClick={() => edit({ kind: "vaccination" })}
              aria-label="ვაქცინაციის დამატება"
            >
              <Plus size={19} />
            </button>
          </div>
          {due ? (
            <div className="next-vaccine">
              <span className="vaccine-big-icon">
                <Syringe size={28} />
              </span>
              <div className="next-vaccine-copy">
                <VaccinationBadge due={due.due_on} />
                <h3>{due.name}</h3>
                <p>შემდეგი აცრა · {formatDate(due.due_on!, true)}</p>
                <button
                  type="button"
                  className="calendar-chip-btn"
                  onClick={() => downloadVaccinationIcs(pet, due)}
                >
                  <CalendarPlus size={14} />
                  iPhone კალენდარში ჩამატება
                </button>
              </div>
            </div>
          ) : (
            <EmptyState
              compact
              title="პირველი ჩანაწერი, მეტი სიმშვიდე"
              description="დაამატე ჩატარებული აცრა და შემდეგი თარიღი."
              action="აცრის დამატება"
              onAction={() => edit({ kind: "vaccination" })}
            />
          )}
          <div className="care-treatment-strip">
            {dueTreatment ? (
              <>
                <div className="care-treatment-info">
                  <Pill size={16} />
                  <span>
                    <strong>{dueTreatment.name}</strong>
                    <small>
                      {formatDate(dueTreatment.next_due_on!, true)} ·{" "}
                      {countdown(dueTreatment.next_due_on!).label}
                    </small>
                  </span>
                </div>
                <button
                  type="button"
                  className="calendar-chip-btn"
                  onClick={() => downloadTreatmentIcs(pet, dueTreatment)}
                >
                  <CalendarPlus size={14} />
                  კალენდარში
                </button>
              </>
            ) : (
              <>
                <div className="care-treatment-info">
                  <Pill size={16} />
                  <span>
                    <strong>პარაზიტები და წამლები</strong>
                    <small>დაამატე რწყილის, ტკიპის ან ჭიების გრაფიკი</small>
                  </span>
                </div>
                <button
                  type="button"
                  className="calendar-chip-btn"
                  onClick={() => edit({ kind: "treatment" })}
                >
                  <Plus size={14} />
                  დამატება
                </button>
              </>
            )}
          </div>
          <button
            type="button"
            className="card-footer-link"
            onClick={() => go("health")}
          >
            ჯანმრთელობის სივრცე
            <span>
              {data.vaccinations.length + data.treatments.length} ჩანაწერი
              <ArrowUpRight size={17} />
            </span>
          </button>
        </section>
        <section className="card walk-summary">
          <div className="card-heading">
            <span className="card-icon sage-icon">
              <MapPin size={22} />
            </span>
            <span className="walk-kicker">ერთად, ღია ცის ქვეშ</span>
          </div>
          <h2>
            პატარა ნაბიჯები.
            <br />
            დიდი თავგადასავლები.
          </h2>
          <div className="walk-summary-stats">
            <div>
              <strong>
                {distance.toFixed(2)}
                <small>კმ</small>
              </strong>
              <span>გავლილი გზა</span>
            </div>
            <span />
            <div>
              <strong>
                {coins}
                <small>ქულა</small>
              </strong>
              <span>PawCoins</span>
            </div>
          </div>
          <Button variant="secondary" onClick={() => go("walk")}>
            გავისეირნოთ
            <ArrowUpRight size={17} />
          </Button>
        </section>
        <section className="card memories-preview">
          <div className="card-heading">
            <div>
              <span className="eyebrow">ღირს შესანახად</span>
              <h2>თქვენი პატარა ამბები</h2>
            </div>
            <span className="card-icon rose-icon">
              <Camera size={21} />
            </span>
          </div>
          {data.memories.length ? (
            <div className="mini-memories">
              {data.memories.slice(0, 3).map((memory) => (
                <button
                  key={memory.id}
                  type="button"
                  onClick={() => go("memories")}
                  aria-label={memory.caption}
                >
                  <Photo path={memory.photo_path} alt={memory.caption} />
                </button>
              ))}
            </div>
          ) : (
            <EmptyState
              compact
              kind="memory"
              title="საუკეთესო ამბები ჯერ წინ არის"
              description="პირველი ფოტო შენს ხელშია."
              action="მოგონების დამატება"
              onAction={() => edit({ kind: "memory" })}
            />
          )}
          <button
            className="card-footer-link"
            type="button"
            onClick={() => go("memories")}
          >
            ყველა მოგონება
            <ArrowUpRight size={17} />
          </button>
        </section>
        <section className="card vet-preview">
          <div className="card-heading">
            <h2>სანდო ხელში</h2>
            <ShieldCheck size={21} />
          </div>
          {data.vets[0] ? (
            <>
              <span className="vet-monogram">
                {data.vets[0].name.slice(0, 1)}
              </span>
              <h3>{data.vets[0].name}</h3>
              <p>
                {[data.vets[0].clinic || "პირადი ვეტერინარი", data.vets[0].phone]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <a
                className="btn btn-secondary"
                href={phoneHref(data.vets[0].phone) || undefined}
                aria-label={`ერთი დაჭერით დარეკვა ექიმთან: ${data.vets[0].name}`}
              >
                <Phone size={16} />
                ერთი დაჭერით დარეკვა
              </a>
            </>
          ) : (
            <EmptyState
              compact
              title="შენი სანდო ვეტერინარი"
              description="შეინახე კონტაქტი, რომ საჭირო დროს ახლოს იყოს."
              action="კონტაქტის დამატება"
              onAction={() => edit({ kind: "vet" })}
            />
          )}
        </section>
        <button
          type="button"
          className="card club-invitation"
          onClick={() => go("club")}
        >
          <span className="club-symbol" aria-hidden="true">
            <PawPrint size={24} />
          </span>
          <span>
            <small>PetLog-ის კლუბი</small>
            <strong>
              კარგი მეგობრები.
              <br />
              განსაკუთრებული შესაძლებლობები.
            </strong>
            <span>
              აღმოაჩინე კლუბი და სტენდები
              <ArrowRight size={16} />
            </span>
          </span>
          <span className="round-arrow">
            <ArrowUpRight size={22} />
          </span>
        </button>
      </div>
    </>
  );
}

export function HealthPage({
  pet,
  data,
  edit,
  remove,
}: {
  pet: Pet;
  data: PetData;
  edit: (editor: Editor) => void;
  remove: (target: DeleteTarget) => void;
}) {
  const [tab, setTab] = useState<"vaccinations" | "treatments" | "vets">(
    "vaccinations",
  );
  const [filter, setFilter] = useState<"all" | "due">("all");
  const [treatmentFilter, setTreatmentFilter] = useState<
    "all" | "parasite" | "medication" | "due"
  >("all");
  const vaccinations = data.vaccinations.filter(
    (item) => filter === "all" || (item.due_on && daysUntil(item.due_on) <= 30),
  );
  const treatments = data.treatments.filter((item) => {
    if (treatmentFilter === "parasite") return item.kind === "parasite";
    if (treatmentFilter === "medication") return item.kind === "medication";
    if (treatmentFilter === "due") {
      return Boolean(item.next_due_on && daysUntil(item.next_due_on) <= 14);
    }
    return true;
  });

  const addButtonLabel =
    tab === "vaccinations"
      ? "აცრის დამატება"
      : tab === "treatments"
        ? "პროცედურის დამატება"
        : "ვეტერინარის დამატება";

  return (
    <>
      <SectionHead
        eyebrow="ზრუნვა იწყება ყურადღებით"
        title="ჯანმრთელობის სივრცე"
        description="აცრები, პარაზიტებისგან დაცვა, წამლები და სანდო კონტაქტები."
      >
        <Button
          variant="terracotta"
          onClick={() =>
            edit({
              kind:
                tab === "vaccinations"
                  ? "vaccination"
                  : tab === "treatments"
                    ? "treatment"
                    : "vet",
            })
          }
        >
          <Plus size={18} />
          {addButtonLabel}
        </Button>
      </SectionHead>
      <div className="page-tabs" aria-label="ჯანმრთელობის კატეგორია">
        <button
          type="button"
          className={tab === "vaccinations" ? "active" : ""}
          aria-pressed={tab === "vaccinations"}
          onClick={() => setTab("vaccinations")}
        >
          <Syringe size={17} />
          ვაქცინაციები<span>{data.vaccinations.length}</span>
        </button>
        <button
          type="button"
          className={tab === "treatments" ? "active" : ""}
          aria-pressed={tab === "treatments"}
          onClick={() => setTab("treatments")}
        >
          <Pill size={17} />
          პარაზიტები და წამლები<span>{data.treatments.length}</span>
        </button>
        <button
          type="button"
          className={tab === "vets" ? "active" : ""}
          aria-pressed={tab === "vets"}
          onClick={() => setTab("vets")}
        >
          <ShieldCheck size={17} />
          ვეტერინარები<span>{data.vets.length}</span>
        </button>
      </div>
      {tab === "vaccinations" ? (
        <>
          <div className="list-toolbar">
            <p>თითოეული ჩანაწერი, მეტი სიმშვიდისთვის.</p>
            <label className="filter-select">
              <select
                aria-label="აცრების ფილტრი"
                value={filter}
                onChange={(event) =>
                  setFilter(event.target.value as typeof filter)
                }
              >
                <option value="all">ყველა აცრა</option>
                <option value="due">მომავალი 30 დღე / გადაცილებული</option>
              </select>
            </label>
          </div>
          {vaccinations.length ? (
            <div className="health-grid">
              {vaccinations.map((item) => (
                <article className="card vaccination-card" key={item.id}>
                  <div className="card-heading">
                    <span className="card-icon sage-icon">
                      <Syringe size={22} />
                    </span>
                    <VaccinationBadge due={item.due_on} />
                  </div>
                  {item.vaccine_category && (
                    <span className="vax-category-tag">
                      {item.vaccine_category}
                    </span>
                  )}
                  <h2>{item.name}</h2>
                  <p className="muted">
                    {item.clinic || "კლინიკა არ არის მითითებული"}
                  </p>
                  <dl className="detail-list">
                    <div>
                      <dt>ჩატარების თარიღი</dt>
                      <dd>{formatDate(item.administered_on, true)}</dd>
                    </div>
                    <div>
                      <dt>შემდეგი აცრა</dt>
                      <dd>
                        {item.due_on
                          ? formatDate(item.due_on, true)
                          : "არ არის მითითებული"}
                      </dd>
                    </div>
                    {item.manufacturer && (
                      <div>
                        <dt>პრეპარატი / მწარმოებელი</dt>
                        <dd>{item.manufacturer}</dd>
                      </div>
                    )}
                    {item.batch_number && (
                      <div>
                        <dt>სერიის / პარტიის №</dt>
                        <dd>{item.batch_number}</dd>
                      </div>
                    )}
                    {item.veterinarian && (
                      <div>
                        <dt>ვეტერინარი</dt>
                        <dd>{item.veterinarian}</dd>
                      </div>
                    )}
                  </dl>
                  {item.notes && <p className="record-note">{item.notes}</p>}
                  <div className="record-actions">
                    <div className="record-actions-left">
                      <Button
                        variant="ghost"
                        onClick={() => edit({ kind: "vaccination", item })}
                      >
                        <Pencil size={15} />
                        რედაქტირება
                      </Button>
                      {item.due_on && (
                        <button
                          type="button"
                          className="calendar-chip-btn"
                          onClick={() => downloadVaccinationIcs(pet, item)}
                          title="iPhone / Apple კალენდარში ჩამატება"
                        >
                          <CalendarPlus size={14} />
                          კალენდარში
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      className="icon-button danger-text"
                      aria-label={`${item.name} — წაშლა`}
                      onClick={() =>
                        remove({
                          table: "vaccinations",
                          id: item.id,
                          title: item.name,
                        })
                      }
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <section className="card">
              <EmptyState
                title={
                  filter === "due"
                    ? "ამ პერიოდში დაგეგმილი აცრა არ არის"
                    : "ზრუნვის ისტორია შენით იწყება"
                }
                description={
                  filter === "due"
                    ? "ყველა ჩანაწერის სანახავად შეცვალე ფილტრი."
                    : "დაამატე შენი მეგობრის პირველი ვაქცინაცია."
                }
                action="აცრის დამატება"
                onAction={() => edit({ kind: "vaccination" })}
              />
            </section>
          )}
        </>
      ) : tab === "treatments" ? (
        <>
          <div className="list-toolbar">
            <p>
              რწყილების, ტკიპების, ჭიებისა და დანიშნული წამლების კალენდარი.
            </p>
            <label className="filter-select">
              <select
                aria-label="პროცედურების ფილტრი"
                value={treatmentFilter}
                onChange={(event) =>
                  setTreatmentFilter(
                    event.target.value as typeof treatmentFilter,
                  )
                }
              >
                <option value="all">ყველა პროცედურა</option>
                <option value="due">მომავალი 14 დღე / გადაცილებული</option>
                <option value="parasite">მხოლოდ პარაზიტები</option>
                <option value="medication">მხოლოდ წამლები / ვიტამინები</option>
              </select>
            </label>
          </div>
          {treatments.length ? (
            <div className="health-grid">
              {treatments.map((item) => (
                <article className="card vaccination-card" key={item.id}>
                  <div className="card-heading">
                    <span className="card-icon warm">
                      <Pill size={22} />
                    </span>
                    <VaccinationBadge due={item.next_due_on} />
                  </div>
                  <span className="vax-category-tag">
                    {item.kind === "parasite"
                      ? `პარაზიტებისგან დაცვა${item.category ? ` · ${item.category}` : ""}`
                      : `მედიკამენტი${item.category ? ` · ${item.category}` : ""}`}
                  </span>
                  <h2>{item.name}</h2>
                  {item.dosage && <p className="muted">დოზა: {item.dosage}</p>}
                  <dl className="detail-list">
                    <div>
                      <dt>მიცემის თარიღი</dt>
                      <dd>{formatDate(item.administered_on, true)}</dd>
                    </div>
                    <div>
                      <dt>შემდეგი მიღება</dt>
                      <dd>
                        {item.next_due_on
                          ? formatDate(item.next_due_on, true)
                          : "ერთჯერადი / არ არის მითითებული"}
                      </dd>
                    </div>
                    {item.frequency_days !== null && item.frequency_days > 0 && (
                      <div>
                        <dt>ინტერვალი</dt>
                        <dd>ყოველ {item.frequency_days} დღეში</dd>
                      </div>
                    )}
                  </dl>
                  {item.notes && <p className="record-note">{item.notes}</p>}
                  <div className="record-actions">
                    <div className="record-actions-left">
                      <Button
                        variant="ghost"
                        onClick={() => edit({ kind: "treatment", item })}
                      >
                        <Pencil size={15} />
                        რედაქტირება
                      </Button>
                      {item.next_due_on && (
                        <button
                          type="button"
                          className="calendar-chip-btn"
                          onClick={() => downloadTreatmentIcs(pet, item)}
                          title="iPhone / Apple კალენდარში ჩამატება"
                        >
                          <CalendarPlus size={14} />
                          კალენდარში
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      className="icon-button danger-text"
                      aria-label={`${item.name} — წაშლა`}
                      onClick={() =>
                        remove({
                          table: "treatments",
                          id: item.id,
                          title: item.name,
                        })
                      }
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <section className="card">
              <EmptyState
                title={
                  treatmentFilter === "due"
                    ? "უახლოეს 14 დღეში დაგეგმილი მიღება არ არის"
                    : "პარაზიტებისა და წამლების კალენდარი ცარიელია"
                }
                description={
                  treatmentFilter === "due"
                    ? "ყველა ჩანაწერის სანახავად შეცვალე ფილტრი."
                    : "დაამატე Bravecto, Simparica, ჭიების წამალი ან კურსი და ჩაამატე შეხსენება კალენდარში."
                }
                action="პროცედურის დამატება"
                onAction={() => edit({ kind: "treatment" })}
              />
            </section>
          )}
        </>
      ) : data.vets.length ? (
        <div className="health-grid">
          {data.vets.map((item) => (
            <article className="card vet-card" key={item.id}>
              <div className="card-heading">
                <span className="vet-monogram">{item.name.slice(0, 1)}</span>
                <ShieldCheck size={21} />
              </div>
              <h2>{item.name}</h2>
              <p className="muted">{item.clinic || "შენი ვეტერინარი"}</p>
              {item.address && (
                <p className="address-line">
                  <MapPin size={16} />
                  {item.address}
                </p>
              )}
              {item.notes && <p className="record-note">{item.notes}</p>}
              <a
                className="btn btn-secondary"
                href={phoneHref(item.phone) || undefined}
              >
                <Phone size={16} />
                {item.phone}
              </a>
              <div className="record-actions">
                <Button
                  variant="ghost"
                  onClick={() => edit({ kind: "vet", item })}
                >
                  <Pencil size={15} />
                  რედაქტირება
                </Button>
                <button
                  type="button"
                  className="icon-button danger-text"
                  aria-label={`${item.name} — წაშლა`}
                  onClick={() =>
                    remove({
                      table: "vet_contacts",
                      id: item.id,
                      title: item.name,
                    })
                  }
                >
                  <Trash2 size={17} />
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="card">
          <EmptyState
            title="სანდო ადამიანი, ერთი ზარის მანძილზე"
            description="დაამატე შენი ვეტერინარის საკონტაქტო ინფორმაცია."
            action="ვეტერინარის დამატება"
            onAction={() => edit({ kind: "vet" })}
          />
        </section>
      )}
    </>
  );
}

export function MemoriesPage({
  data,
  edit,
  remove,
}: {
  data: PetData;
  edit: (editor: Editor) => void;
  remove: (target: DeleteTarget) => void;
}) {
  const [view, setView] = useState<Memory | null>(null);
  return (
    <>
      <SectionHead
        eyebrow="პატარა წამები, დიდი ბედნიერება"
        title="თქვენი მოგონებები"
        description="ამბები, რომლებსაც ისევ და ისევ დაუბრუნდები."
      >
        <Button variant="terracotta" onClick={() => edit({ kind: "memory" })}>
          <Plus size={18} />
          მოგონების დამატება
        </Button>
      </SectionHead>
      {data.memories.length ? (
        <div className="memories-grid">
          {data.memories.map((item) => (
            <article className="card memory-card" key={item.id}>
              <button
                type="button"
                className="memory-image"
                onClick={() => setView(item)}
                aria-label={`${item.caption} — ფოტოს ნახვა`}
              >
                <Photo path={item.photo_path} alt={item.caption} />
              </button>
              <div className="memory-copy">
                <time dateTime={item.taken_on}>
                  {formatDate(item.taken_on, true)}
                </time>
                <h2>{item.caption}</h2>
                <div className="record-actions">
                  <Button
                    variant="ghost"
                    onClick={() => edit({ kind: "memory", item })}
                  >
                    <Pencil size={15} />
                    რედაქტირება
                  </Button>
                  <button
                    type="button"
                    className="icon-button danger-text"
                    aria-label={`${item.caption} — წაშლა`}
                    onClick={() =>
                      remove({
                        table: "memories",
                        id: item.id,
                        title: item.caption,
                        photo: item.photo_path,
                      })
                    }
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="card memories-empty">
          <EmptyState
            kind="memory"
            title="თქვენი პირველი ამბავი ჯერ წინ არის"
            description="ატვირთე საყვარელი ფოტო და შეინახე ის პატარა წამი, რომელიც დიდ ბედნიერებას გჩუქნის."
            action="პირველი მოგონების დამატება"
            onAction={() => edit({ kind: "memory" })}
          />
          <div className="empty-caption">
            <Heart size={15} />
            ზოგი წამი სამუდამოდ რჩება.
          </div>
        </section>
      )}
      {view && (
        <Dialog title={view.caption} wide onClose={() => setView(null)}>
          <Photo
            className="lightbox-photo"
            path={view.photo_path}
            alt={view.caption}
          />
          <p className="muted">{formatDate(view.taken_on, true)}</p>
        </Dialog>
      )}
    </>
  );
}

export function RecordEditor({
  editor,
  pet,
  primaryVet,
  onClose,
  onSaved,
}: {
  editor: Editor;
  pet: Pet;
  primaryVet?: VetContact;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const item = editor.item;
  const initialVax = editor.kind === "vaccination" ? editor.item : undefined;
  const initialTreat = editor.kind === "treatment" ? editor.item : undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const preview = useLocalPhoto(file);
  const lock = useRef(false);

  const [presetId, setPresetId] = useState<string>("");
  const [vaxCategory, setVaxCategory] = useState(
    initialVax?.vaccine_category || "",
  );
  const [vaxName, setVaxName] = useState(initialVax?.name || "");
  const [vaxManufacturer, setVaxManufacturer] = useState(
    initialVax?.manufacturer || "",
  );
  const [vaxBatch, setVaxBatch] = useState(initialVax?.batch_number || "");
  const [vaxVet, setVaxVet] = useState(
    initialVax?.veterinarian ?? (!initialVax && primaryVet ? primaryVet.name : ""),
  );
  const [vaxAdminDate, setVaxAdminDate] = useState(
    initialVax?.administered_on || today(),
  );
  const [vaxDueDate, setVaxDueDate] = useState(initialVax?.due_on || "");

  // Treatment states
  const [treatPresetId, setTreatPresetId] = useState<string>("");
  const [treatKind, setTreatKind] = useState<TreatmentKind>(
    initialTreat?.kind || "parasite",
  );
  const [treatCategory, setTreatCategory] = useState(
    initialTreat?.category || "რწყილი და ტკიპა",
  );
  const [treatName, setTreatName] = useState(initialTreat?.name || "");
  const [treatDosage, setTreatDosage] = useState(initialTreat?.dosage || "");
  const [treatFreq, setTreatFreq] = useState(
    initialTreat?.frequency_days !== null &&
      initialTreat?.frequency_days !== undefined
      ? String(initialTreat.frequency_days)
      : "30",
  );
  const [treatAdminDate, setTreatAdminDate] = useState(
    initialTreat?.administered_on || today(),
  );
  const [treatNextDate, setTreatNextDate] = useState(
    initialTreat?.next_due_on || "",
  );
  const [treatNotes, setTreatNotes] = useState(initialTreat?.notes || "");

  const primarySpeciesPresets = VACCINE_PRESETS.filter(
    (preset) => preset.species === pet.species,
  );
  const parasitePresets = VACCINE_PRESETS.filter(
    (preset) => preset.species === "all",
  );
  const otherSpeciesPresets = VACCINE_PRESETS.filter(
    (preset) => preset.species !== pet.species && preset.species !== "all",
  );

  function applyPreset(nextId: string) {
    const prevPreset = VACCINE_PRESETS.find((preset) => preset.id === presetId);
    setPresetId(nextId);
    const match = VACCINE_PRESETS.find((preset) => preset.id === nextId);
    if (!match) return;
    setVaxCategory(match.category);
    setVaxName(match.name);
    if (
      !vaxManufacturer.trim() ||
      (prevPreset && vaxManufacturer.trim() === prevPreset.defaultManufacturer)
    ) {
      setVaxManufacturer(match.defaultManufacturer);
    }
    if (vaxAdminDate && match.intervalMonths > 0) {
      setVaxDueDate(addMonths(vaxAdminDate, match.intervalMonths));
    }
  }

  function applyTreatmentPreset(nextId: string) {
    setTreatPresetId(nextId);
    const match = TREATMENT_PRESETS.find((preset) => preset.id === nextId);
    if (!match) return;
    setTreatKind(match.kind);
    setTreatCategory(match.category);
    setTreatName(match.name);
    setTreatFreq(String(match.frequencyDays));
    if (treatAdminDate && match.frequencyDays > 0) {
      setTreatNextDate(addDays(treatAdminDate, match.frequencyDays));
    }
  }

  const activePreset = VACCINE_PRESETS.find((preset) => preset.id === presetId);
  const activeTreatPreset = TREATMENT_PRESETS.find(
    (preset) => preset.id === treatPresetId,
  );
  const title = `${item ? "რედაქტირება" : "დამატება"} — ${
    editor.kind === "vaccination"
      ? "ვაქცინაცია"
      : editor.kind === "treatment"
        ? "პარაზიტები და წამლები"
        : editor.kind === "vet"
          ? "ვეტერინარი"
          : "მოგონება"
  }`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const values = new FormData(event.currentTarget);
    const value = (name: string) => String(values.get(name) || "").trim();
    if (editor.kind === "vaccination") {
      if (!vaxName.trim()) {
        setError("მიუთითე ვაქცინის დასახელება.");
        return;
      }
      if (vaxDueDate && vaxDueDate < vaxAdminDate) {
        setError("შემდეგი აცრის თარიღი ჩატარების თარიღზე ადრე ვერ იქნება.");
        return;
      }
    }
    if (editor.kind === "treatment") {
      if (!treatName.trim()) {
        setError("მიუთითე პრეპარატის ან პროცედურის სახელი.");
        return;
      }
      if (treatNextDate && treatNextDate < treatAdminDate) {
        setError("შემდეგი მიღების თარიღი წინა თარიღზე ადრე ვერ იქნება.");
        return;
      }
    }
    if (editor.kind === "vet") {
      if (!value("name")) {
        setError("მიუთითე ვეტერინარის სახელი.");
        return;
      }
      if (!phoneHref(value("phone"))) {
        setError("მიუთითე სწორი ტელეფონის ნომერი, 7–15 ციფრი.");
        return;
      }
    }
    if (editor.kind === "memory" && !value("caption")) {
      setError("მიუთითე ფოტოს მოკლე აღწერა.");
      return;
    }

    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (editor.kind === "vaccination")
        await saveVaccination(
          {
            pet_id: pet.id,
            vaccine_category: vaxCategory.trim(),
            name: vaxName.trim(),
            manufacturer: vaxManufacturer.trim(),
            batch_number: vaxBatch.trim(),
            veterinarian: vaxVet.trim(),
            administered_on: vaxAdminDate,
            due_on: vaxDueDate || null,
            clinic: value("clinic"),
            notes: value("notes"),
          },
          editor.item?.id,
        );
      else if (editor.kind === "treatment") {
        const parsedFreq = treatFreq.trim() ? Number(treatFreq.trim()) : null;
        await saveTreatment(
          {
            pet_id: pet.id,
            kind: treatKind,
            category: treatCategory.trim(),
            name: treatName.trim(),
            dosage: treatDosage.trim(),
            frequency_days:
              parsedFreq !== null && Number.isFinite(parsedFreq)
                ? parsedFreq
                : null,
            administered_on: treatAdminDate,
            next_due_on: treatNextDate || null,
            notes: treatNotes.trim(),
          },
          editor.item?.id,
        );
      } else if (editor.kind === "vet")
        await saveVet(
          {
            pet_id: pet.id,
            name: value("name"),
            clinic: value("clinic"),
            phone: value("phone"),
            address: value("address"),
            notes: value("notes"),
          },
          editor.item?.id,
        );
      else
        await saveMemory(
          {
            pet_id: pet.id,
            caption: value("caption"),
            taken_on: value("taken_on"),
          },
          file,
          editor.item,
        );
      await onSaved();
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose} busy={busy}>
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <p className="modal-description">
          {pet.name} · ინფორმაცია შენს პირად სივრცეში შეინახება.
        </p>
        <fieldset disabled={busy}>
          {editor.kind === "vaccination" ? (
            <>
              <label className="field">
                აირჩიე კონკრეტული აცრა ან პროფილაქტიკა
                <select
                  aria-label="ვაქცინის შაბლონის არჩევა"
                  value={presetId}
                  onChange={(event) => applyPreset(event.target.value)}
                >
                  <option value="">— აირჩიე აცრა ან ჩაწერე ხელით —</option>
                  <optgroup
                    label={
                      pet.species === "dog"
                        ? "ძაღლის ვაქცინები"
                        : "კატის ვაქცინები"
                    }
                  >
                    {primarySpeciesPresets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="პარაზიტების პროფილაქტიკა">
                    {parasitePresets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup
                    label={
                      pet.species === "dog"
                        ? "კატის ვაქცინები"
                        : "ძაღლის ვაქცინები"
                    }
                  >
                    {otherSpeciesPresets.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <label className="field">
                ვაქცინის დასახელება
                <input
                  name="name"
                  value={vaxName}
                  onChange={(event) => setVaxName(event.target.value)}
                  placeholder="მაგ: ცოფის ვაქცინა (Rabies)"
                  required
                  maxLength={160}
                  pattern=".*\S.*"
                />
              </label>
              <div className="form-columns">
                <label className="field">
                  კატეგორია
                  <select
                    name="vaccine_category"
                    value={vaxCategory}
                    onChange={(event) => setVaxCategory(event.target.value)}
                  >
                    <option value="">აირჩიე კატეგორია</option>
                    <option value="საწყისი (ლეკვებისთვის)">
                      საწყისი (ლეკვებისთვის)
                    </option>
                    <option value="ძირითადი კომპლექსური">
                      ძირითადი კომპლექსური
                    </option>
                    <option value="სავალდებულო აცრა">სავალდებულო აცრა</option>
                    <option value="დამატებითი აცრა">დამატებითი აცრა</option>
                    <option value="პროფილაქტიკა">პროფილაქტიკა</option>
                  </select>
                </label>
                <label className="field">
                  პრეპარატი / მწარმოებელი
                  <input
                    name="manufacturer"
                    value={vaxManufacturer}
                    onChange={(event) => setVaxManufacturer(event.target.value)}
                    placeholder={
                      activePreset?.manufacturerHint ||
                      "მაგ: Nobivac, Vanguard, Bravecto"
                    }
                    maxLength={120}
                  />
                </label>
              </div>
              <div className="form-columns">
                <label className="field">
                  სერიის / პარტიის №
                  <input
                    name="batch_number"
                    value={vaxBatch}
                    onChange={(event) => setVaxBatch(event.target.value)}
                    placeholder="მაგ: A412C01"
                    maxLength={80}
                  />
                </label>
                <label className="field">
                  ვეტერინარი
                  <input
                    name="veterinarian"
                    value={vaxVet}
                    onChange={(event) => setVaxVet(event.target.value)}
                    placeholder="ექიმის სახელი და გვარი"
                    maxLength={120}
                  />
                </label>
              </div>
              <div className="form-columns">
                <label className="field">
                  ჩატარების თარიღი
                  <input
                    type="date"
                    name="administered_on"
                    required
                    max={today()}
                    value={vaxAdminDate}
                    onChange={(event) => {
                      const nextDate = event.target.value;
                      setVaxAdminDate(nextDate);
                      if (activePreset && nextDate) {
                        setVaxDueDate(
                          addMonths(nextDate, activePreset.intervalMonths),
                        );
                      }
                    }}
                  />
                </label>
                <label className="field">
                  შემდეგი აცრა
                  <input
                    type="date"
                    name="due_on"
                    value={vaxDueDate}
                    onChange={(event) => setVaxDueDate(event.target.value)}
                  />
                </label>
              </div>
              <label className="field">
                კლინიკა
                <input
                  name="clinic"
                  defaultValue={
                    editor.item?.clinic ??
                    (!editor.item && primaryVet ? primaryVet.clinic : "")
                  }
                  placeholder="ვეტერინარული კლინიკის სახელი"
                  maxLength={160}
                />
              </label>
              <label className="field">
                შენიშვნა / დოზა / რეაქცია
                <textarea
                  name="notes"
                  defaultValue={editor.item?.notes || ""}
                  placeholder="მაგ: დოზა 1 მლ, გვერდითი რეაქცია არ ყოფილა"
                  maxLength={2000}
                  rows={3}
                />
              </label>
            </>
          ) : editor.kind === "treatment" ? (
            <>
              <label className="field">
                სწრაფი შაბლონი
                <select
                  aria-label="პროცედურის შაბლონის არჩევა"
                  value={treatPresetId}
                  onChange={(event) => applyTreatmentPreset(event.target.value)}
                >
                  <option value="">— აირჩიე ან შეიყვანე ხელით —</option>
                  {TREATMENT_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="form-columns">
                <label className="field">
                  ტიპი
                  <select
                    value={treatKind}
                    onChange={(event) =>
                      setTreatKind(event.target.value as TreatmentKind)
                    }
                  >
                    <option value="parasite">პარაზიტებისგან დაცვა</option>
                    <option value="medication">წამალი / ვიტამინი</option>
                  </select>
                </label>
                <label className="field">
                  კატეგორია
                  <input
                    value={treatCategory}
                    onChange={(event) => setTreatCategory(event.target.value)}
                    placeholder="მაგ: რწყილი და ტკიპა, ჭიები"
                    maxLength={60}
                  />
                </label>
              </div>
              <label className="field">
                პრეპარატის დასახელება
                <input
                  value={treatName}
                  onChange={(event) => setTreatName(event.target.value)}
                  placeholder="მაგ: Simparica Trio ან Drontal Plus"
                  required
                  maxLength={160}
                  pattern=".*\S.*"
                />
              </label>
              <div className="form-columns">
                <label className="field">
                  დოზირება
                  <input
                    value={treatDosage}
                    onChange={(event) => setTreatDosage(event.target.value)}
                    placeholder={
                      activeTreatPreset?.dosageHint || "მაგ: 1 ტაბლეტი"
                    }
                    maxLength={120}
                  />
                </label>
                <label className="field">
                  ინტერვალი (დღე)
                  <input
                    type="text"
                    inputMode="numeric"
                    value={treatFreq}
                    onChange={(event) => {
                      const clean = event.target.value.replace(/\D/g, "");
                      setTreatFreq(clean);
                      const days = Number(clean);
                      if (treatAdminDate && Number.isFinite(days) && days > 0) {
                        setTreatNextDate(addDays(treatAdminDate, days));
                      }
                    }}
                    placeholder="მაგ: 30 ან 90 (0 = ერთჯერადი)"
                    maxLength={4}
                  />
                </label>
              </div>
              <div className="form-columns">
                <label className="field">
                  მიცემის თარიღი
                  <input
                    type="date"
                    required
                    max={today()}
                    value={treatAdminDate}
                    onChange={(event) => {
                      const nextAdmin = event.target.value;
                      setTreatAdminDate(nextAdmin);
                      const days = Number(treatFreq);
                      if (nextAdmin && Number.isFinite(days) && days > 0) {
                        setTreatNextDate(addDays(nextAdmin, days));
                      }
                    }}
                  />
                </label>
                <label className="field">
                  შემდეგი მიღება
                  <input
                    type="date"
                    value={treatNextDate}
                    onChange={(event) => setTreatNextDate(event.target.value)}
                  />
                </label>
              </div>
              <label className="field">
                შენიშვნა
                <textarea
                  value={treatNotes}
                  onChange={(event) => setTreatNotes(event.target.value)}
                  placeholder="მაგ: მისცეს საუზმესთან ერთად"
                  maxLength={2000}
                  rows={3}
                />
              </label>
            </>
          ) : editor.kind === "vet" ? (
            <>
              <label className="field">
                ვეტერინარის სახელი
                <input
                  name="name"
                  defaultValue={editor.item?.name || ""}
                  required
                  maxLength={160}
                  pattern=".*\S.*"
                />
              </label>
              <label className="field">
                კლინიკა
                <input
                  name="clinic"
                  defaultValue={editor.item?.clinic || ""}
                  maxLength={160}
                />
              </label>
              <label className="field">
                ტელეფონი
                <input
                  type="tel"
                  name="phone"
                  defaultValue={editor.item?.phone || ""}
                  required
                  maxLength={32}
                  autoComplete="tel"
                />
              </label>
              <label className="field">
                მისამართი
                <input
                  name="address"
                  defaultValue={editor.item?.address || ""}
                  maxLength={300}
                />
              </label>
              <label className="field">
                შენიშვნა
                <textarea
                  name="notes"
                  defaultValue={editor.item?.notes || ""}
                  maxLength={2000}
                  rows={3}
                />
              </label>
            </>
          ) : (
            <>
              <label className="photo-upload memory-upload">
                {preview ? (
                  <img src={preview} alt="არჩეული მოგონება" />
                ) : editor.item ? (
                  <Photo
                    path={editor.item.photo_path}
                    alt={editor.item.caption}
                  />
                ) : (
                  <Camera size={32} />
                )}
                <strong>
                  {preview || editor.item ? "ფოტოს შეცვლა" : "აირჩიე შენი ფოტო"}
                </strong>
                <small>JPG, PNG, WebP ან iPhone ფოტო</small>
                <Upload size={18} />
                <input
                  type="file"
                  accept="image/*"
                  aria-label="მოგონების ფოტოს არჩევა"
                  required={!editor.item && !file}
                  onChange={(event) => setFile(event.target.files?.[0] || null)}
                />
              </label>
              <label className="field">
                რა ამბავი აქვს ამ ფოტოს?
                <input
                  name="caption"
                  defaultValue={editor.item?.caption || ""}
                  required
                  maxLength={300}
                  pattern=".*\S.*"
                />
              </label>
              <label className="field">
                მოგონების თარიღი
                <input
                  type="date"
                  name="taken_on"
                  defaultValue={editor.item?.taken_on || today()}
                  required
                  max={today()}
                />
              </label>
            </>
          )}
        </fieldset>
        {error && <ErrorNotice message={error} />}
        <div className="modal-actions">
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={onClose}
          >
            გაუქმება
          </Button>
          <Button type="submit" busy={busy}>
            შენახვა
            <ArrowRight size={17} />
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
export type DeleteTarget = {
  table: "vaccinations" | "treatments" | "vet_contacts" | "memories";
  id: string;
  title: string;
  photo?: string;
};
export function DeleteRecordDialog({
  target,
  onClose,
  onSaved,
}: {
  target: DeleteTarget;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await deleteRecord(target.table, target.id);
      if (target.photo) await removePhoto(target.photo).catch(() => undefined);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog title="ჩანაწერის წაშლა" onClose={onClose} busy={busy}>
      <p className="modal-description">
        „{target.title}“ წაიშლება შენი ანგარიშიდან. ამ მოქმედების დაბრუნება
        შეუძლებელია.
      </p>
      {error && <ErrorNotice message={error} />}
      <div className="modal-actions">
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          გაუქმება
        </Button>
        <Button variant="danger" onClick={() => void remove()} busy={busy}>
          <Trash2 size={16} />
          წაშლა
        </Button>
      </div>
    </Dialog>
  );
}
