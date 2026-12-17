import { useEffect, useRef, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { QRCodeSVG } from "qrcode.react";
import {
  deletePet,
  deletePetTag,
  getProfile,
  savePetTag,
  saveProfile,
} from "./api";
import {
  disableAppLock,
  disableBiometric,
  enableBiometric,
  isBiometricSupported,
  isValidPin,
  markLockPromptCompleted,
  setAutoLock,
  setUserPin,
  type AppLockConfig,
} from "./appLock";
import { downloadCollarTagPng } from "./collarTagCard";
import { ageLabel, formatDate, today } from "./dates";
import { phoneHref } from "./domain";
import { errorMessage } from "./firebase";
import { PetWizard } from "./PetWizard";
import { VaccinationBadge } from "./HealthHub";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FaceId,
  FileText,
  KeyRound,
  Lock,
  LogOut,
  Pencil,
  Phone,
  QrCode,
  ShieldCheck,
  Trash2,
  Unlock,
} from "./components/icons";
import {
  Button,
  Dialog,
  ErrorNotice,
  Photo,
  SectionHead,
} from "./components/UI";
import { buildPublicTagUrl, isPrivatePreviewHost } from "./tagUrl";
import type { Pet, PetData, Profile } from "./types";

export function ProfilePage({
  pet,
  data,
  user,
  profile,
  onProfile,
  onPetSaved,
  onPetDeleted,
  onRefresh,
  onPreviewTag,
  logout,
  walkActive,
  lockConfig,
  onLockConfigChange,
  onLockNow,
}: {
  pet: Pet;
  data: PetData;
  user: User;
  profile: Profile | null;
  onProfile: (profile: Profile | null) => void;
  onPetSaved: (pet: Pet) => void | Promise<void>;
  onPetDeleted: () => void;
  onRefresh: () => Promise<void>;
  onPreviewTag: (tagId: string) => void;
  logout: () => Promise<void>;
  walkActive: boolean;
  lockConfig: AppLockConfig | null;
  onLockConfigChange: (config: AppLockConfig | null) => void;
  onLockNow: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [passportOpen, setPassportOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [displayNameDraft, setDisplayNameDraft] = useState(
    profile?.display_name || "",
  );

  // Anti-loss QR collar tag state
  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [tagOwnerName, setTagOwnerName] = useState(
    data.petTag?.owner_name || profile?.display_name || "",
  );
  const [tagPhone, setTagPhone] = useState(
    data.petTag?.emergency_phone || data.vets[0]?.phone || "",
  );
  const [tagAltPhone, setTagAltPhone] = useState(data.petTag?.alt_phone || "");
  const [tagCity, setTagCity] = useState(data.petTag?.city || "");
  const [tagMedical, setTagMedical] = useState(data.petTag?.medical_note || "");
  const [tagReward, setTagReward] = useState(data.petTag?.reward_note || "");
  const [tagActive, setTagActive] = useState(data.petTag?.active ?? true);
  const [tagLostMode, setTagLostMode] = useState(
    data.petTag?.lost_mode ?? false,
  );
  const [tagBusy, setTagBusy] = useState(false);
  const [tagError, setTagError] = useState("");
  const [tagNotice, setTagNotice] = useState("");
  const [copiedTag, setCopiedTag] = useState(false);
  const qrSvgRef = useRef<SVGSVGElement | null>(null);

  // App lock states
  const [pinDraft, setPinDraft] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [lockBusy, setLockBusy] = useState(false);
  const [lockError, setLockError] = useState("");
  const [lockSaved, setLockSaved] = useState("");
  const [bioSupported, setBioSupported] = useState<boolean | null>(null);

  useEffect(() => {
    setDisplayNameDraft(profile?.display_name || "");
  }, [profile?.display_name]);

  useEffect(() => {
    if (data.petTag) {
      setTagOwnerName(data.petTag.owner_name);
      setTagPhone(data.petTag.emergency_phone);
      setTagAltPhone(data.petTag.alt_phone || "");
      setTagCity(data.petTag.city);
      setTagMedical(data.petTag.medical_note);
      setTagReward(data.petTag.reward_note);
      setTagActive(data.petTag.active);
      setTagLostMode(data.petTag.lost_mode);
    } else {
      setTagOwnerName(profile?.display_name || "");
      setTagPhone("");
      setTagAltPhone("");
      setTagCity("");
      setTagMedical("");
      setTagReward("");
      setTagActive(true);
      setTagLostMode(false);
    }
  }, [data.petTag, pet.id, profile?.display_name]);

  useEffect(() => {
    let active = true;
    void isBiometricSupported().then((supported) => {
      if (active) setBioSupported(supported);
    });
    return () => {
      active = false;
    };
  }, []);

  async function updateProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      await saveProfile(displayNameDraft);
      onProfile(await getProfile());
      setSaved(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (tagBusy) return;
    setTagError("");
    setTagNotice("");
    if (!tagOwnerName.trim()) {
      setTagError("მიუთითე პატრონის სახელი.");
      return;
    }
    if (!phoneHref(tagPhone)) {
      setTagError("მიუთითე სწორი ტელეფონის ნომერი (7–15 ციფრი).");
      return;
    }
    if (tagAltPhone.trim() && !phoneHref(tagAltPhone)) {
      setTagError("სათადარიგო ნომერი არასწორია.");
      return;
    }
    setTagBusy(true);
    try {
      await savePetTag(
        pet,
        {
          owner_name: tagOwnerName,
          emergency_phone: tagPhone,
          alt_phone: tagAltPhone.trim() || null,
          city: tagCity,
          medical_note: tagMedical,
          reward_note: tagReward,
          active: tagActive,
          lost_mode: tagLostMode,
        },
        data.petTag,
      );
      await onRefresh();
      setTagModalOpen(false);
      setTagNotice(
        tagLostMode
          ? "SOS რეჟიმი ჩართულია! შეტყობინება გაეგზავნა PetLog-ის ყველა მომხმარებელს."
          : "QR საყელო შენახულია და მზადაა სკანირებისთვის.",
      );
    } catch (cause) {
      setTagError(errorMessage(cause));
    } finally {
      setTagBusy(false);
    }
  }

  async function handleQuickLostToggle() {
    if (tagBusy || !data.petTag) return;
    setTagBusy(true);
    setTagError("");
    setTagNotice("");
    try {
      const nextLost = !data.petTag.lost_mode;
      await savePetTag(
        pet,
        {
          owner_name: data.petTag.owner_name,
          emergency_phone: data.petTag.emergency_phone,
          alt_phone: data.petTag.alt_phone,
          city: data.petTag.city,
          medical_note: data.petTag.medical_note,
          reward_note: data.petTag.reward_note,
          active: nextLost ? true : data.petTag.active,
          lost_mode: nextLost,
        },
        data.petTag,
      );
      await onRefresh();
      setTagNotice(
        nextLost
          ? "SOS რეჟიმი ჩართულია! შეტყობინება გაეგზავნა PetLog-ის ყველა მომხმარებელს."
          : "SOS დაკარგვის რეჟიმი გამორთულია.",
      );
    } catch (cause) {
      setTagError(errorMessage(cause));
    } finally {
      setTagBusy(false);
    }
  }

  async function handleDeleteTag() {
    if (tagBusy || !data.petTag) return;
    setTagBusy(true);
    setTagError("");
    try {
      await deletePetTag(data.petTag.id);
      await onRefresh();
      setTagNotice("QR საყელო წაიშალა.");
    } catch (cause) {
      setTagError(errorMessage(cause));
    } finally {
      setTagBusy(false);
    }
  }

  async function handleDownloadTagCard() {
    if (!data.petTag) return;
    setTagError("");
    try {
      await downloadCollarTagPng(data.petTag, qrSvgRef.current);
    } catch (cause) {
      setTagError(errorMessage(cause));
    }
  }

  async function handleCopyTagLink() {
    if (!data.petTag) return;
    const url = buildPublicTagUrl(data.petTag.id);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTag(true);
      window.setTimeout(() => setCopiedTag(false), 2500);
    } catch {
      setTagError("ბმულის კოპირება ვერ მოხერხდა.");
    }
  }

  async function removePet() {
    if (busy || confirmation !== pet.name || walkActive) return;
    setBusy(true);
    setError("");
    try {
      await deletePet(pet);
      setDeleting(false);
      onPetDeleted();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadPdf() {
    if (pdfBusy) return;
    setPdfBusy(true);
    setPdfError("");
    try {
      const { downloadPetPassportPdf } = await import("./petPassportPdf");
      await downloadPetPassportPdf({
        pet,
        data,
        profile,
        userEmail: user.email || "",
      });
    } catch (cause) {
      setPdfError(errorMessage(cause));
    } finally {
      setPdfBusy(false);
    }
  }

  async function handleSavePin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lockBusy) return;
    setLockError("");
    setLockSaved("");
    const cleanPin = pinDraft.trim();
    const cleanConfirm = pinConfirm.trim();
    if (!isValidPin(cleanPin)) {
      setLockError("კოდი უნდა შედგებოდეს 4-დან 8 ციფრამდე (მხოლოდ ციფრები).");
      return;
    }
    if (cleanPin !== cleanConfirm) {
      setLockError("შეყვანილი კოდები არ ემთხვევა ერთმანეთს.");
      return;
    }
    setLockBusy(true);
    try {
      const next = await setUserPin(user.uid, cleanPin);
      markLockPromptCompleted(user.uid);
      onLockConfigChange(next);
      setPinDraft("");
      setPinConfirm("");
      setLockSaved(`${next.pinLength}-ნიშნა კოდი დაყენებულია.`);
    } catch (cause) {
      setLockError(errorMessage(cause));
    } finally {
      setLockBusy(false);
    }
  }

  async function handleToggleBiometric() {
    if (lockBusy || !lockConfig) return;
    setLockBusy(true);
    setLockError("");
    setLockSaved("");
    try {
      if (lockConfig.biometricEnabled) {
        const next = disableBiometric(user.uid);
        onLockConfigChange(next);
        setLockSaved("Face ID / ბიომეტრიული განბლოკვა გამორთულია.");
      } else {
        const label =
          profile?.display_name || user.email || pet.name || "PetLog";
        const next = await enableBiometric(user.uid, label);
        onLockConfigChange(next);
        setLockSaved("Face ID / ბიომეტრიული განბლოკვა ჩართულია.");
      }
    } catch (cause) {
      setLockError(errorMessage(cause));
    } finally {
      setLockBusy(false);
    }
  }

  function handleToggleAutoLock(checked: boolean) {
    setLockError("");
    setLockSaved("");
    const next = setAutoLock(user.uid, checked);
    onLockConfigChange(next);
    setLockSaved(
      checked
        ? "ავტომატური დაბლოკვა ჩართულია."
        : "ავტომატური დაბლოკვა გამორთულია.",
    );
  }

  function handleRemoveLock() {
    setLockError("");
    setLockSaved("");
    disableAppLock(user.uid);
    onLockConfigChange(null);
    setPinDraft("");
    setPinConfirm("");
    setLockSaved("კოდით და Face ID-ით დაცვა გამორთულია.");
  }

  const completedWalks = data.walks.filter((walk) => walk.ended_at);
  const totalKm =
    completedWalks.reduce((sum, walk) => sum + Number(walk.distance_m), 0) /
    1000;
  const totalCoins = completedWalks.reduce(
    (sum, walk) => sum + walk.paw_coins,
    0,
  );

  return (
    <>
      <SectionHead
        eyebrow="ყველა პატარა დეტალი მნიშვნელოვანია"
        title="მეგობრის პროფილი"
        description="გაიცანი, შეინახე, გადმოწერე პასპორტი PDF-ად და დაიცავი პირადი სივრცე."
      >
        <div className="profile-head-actions">
          <Button variant="primary" onClick={() => setPassportOpen(true)}>
            <FileText size={17} />
            პასპორტი (PDF)
          </Button>
          <Button variant="secondary" onClick={() => setEditing(true)}>
            <Pencil size={17} />
            რედაქტირება
          </Button>
        </div>
      </SectionHead>
      <div className="profile-layout">
        <section className="card profile-portrait">
          <Photo path={pet.photo_path} alt={pet.name} />
          <div>
            <span className="eyebrow">ჩემი მეგობარი</span>
            <h2>{pet.name}</h2>
            <p>{pet.breed}</p>
            <p className="profile-age-meta">{ageLabel(pet.birth_date)}</p>
          </div>
        </section>
        <section className="card profile-details">
          <div className="card-heading">
            <h2>პირადი ბარათი</h2>
            <ShieldCheck size={22} />
          </div>
          <dl className="detail-list">
            <div>
              <dt>სახელი</dt>
              <dd>{pet.name}</dd>
            </div>
            <div>
              <dt>სახეობა</dt>
              <dd>{pet.species === "dog" ? "ძაღლი" : "კატა"}</dd>
            </div>
            <div>
              <dt>სქესი</dt>
              <dd>{pet.gender === "female" ? "მდედრი" : "მამრი"}</dd>
            </div>
            <div>
              <dt>ჯიში</dt>
              <dd>{pet.breed}</dd>
            </div>
            <div>
              <dt>დაბადების თარიღი</dt>
              <dd>{formatDate(pet.birth_date, true)}</dd>
            </div>
            <div>
              <dt>წონა</dt>
              <dd>{Number(pet.weight_kg).toLocaleString("ka-GE")} კგ</dd>
            </div>
            <div>
              <dt>მიკროჩიპი / ტეგი</dt>
              <dd>{pet.microchip || "არ არის მითითებული"}</dd>
            </div>
            <div>
              <dt>პირადი ვეტერინარი</dt>
              <dd>
                {data.vets[0]
                  ? [data.vets[0].name, data.vets[0].clinic]
                      .filter(Boolean)
                      .join(" · ")
                  : "არ არის მითითებული"}
              </dd>
            </div>
            <div>
              <dt>ექიმის ნომერი</dt>
              <dd>
                {data.vets[0] ? data.vets[0].phone : "არ არის მითითებული"}
              </dd>
            </div>
          </dl>
          {data.vets[0] && phoneHref(data.vets[0].phone) && (
            <div className="passport-card-actions">
              <a
                className="btn btn-secondary"
                href={phoneHref(data.vets[0].phone) || undefined}
                aria-label={`ერთი დაჭერით დარეკვა ექიმთან: ${data.vets[0].name}`}
              >
                <Phone size={16} />
                დარეკვა ექიმთან ({data.vets[0].name})
              </a>
            </div>
          )}
        </section>

        <section className="card passport-summary-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">სრული დოსიე და აცრები</span>
              <h2>{pet.name}-ს პასპორტი / CV (PDF)</h2>
            </div>
            <span className="card-icon sage-icon">
              <FileText size={22} />
            </span>
          </div>
          <p className="muted">
            ჩამოტვირთე სუფთა A4 PDF დოკუმენტი მეგობრის ყველა მონაცემით:
            აცრების ისტორია (სერიით, პრეპარატით, ვეტერინარით), კონტაქტები,
            წონა, მიკროჩიპი და სეირნობის სტატისტიკა.
          </p>
          <div className="passport-mini-metrics">
            <div>
              <strong>{data.vaccinations.length}</strong>
              <span>აცრა</span>
            </div>
            <div>
              <strong>{data.treatments.length}</strong>
              <span>პროცედურა</span>
            </div>
            <div>
              <strong>{data.vets.length}</strong>
              <span>ვეტერინარი</span>
            </div>
            <div>
              <strong>{totalKm.toFixed(1)} კმ</strong>
              <span>სეირნობა</span>
            </div>
          </div>
          {pdfError && <ErrorNotice message={pdfError} />}
          <div className="passport-card-actions">
            <Button
              variant="primary"
              busy={pdfBusy}
              onClick={() => void handleDownloadPdf()}
            >
              <Download size={16} />
              PDF-ად გადმოწერა
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setPdfError("");
                setPassportOpen(true);
              }}
            >
              <FileText size={16} />
              დოკუმენტის ნახვა
            </Button>
          </div>
        </section>

        <section className="card collar-tag-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">დაკარგვისგან დაცვა</span>
              <h2>QR დამცავი საყელო</h2>
            </div>
            <span
              className={`badge ${
                data.petTag?.lost_mode
                  ? "rose"
                  : data.petTag?.active
                    ? "sage"
                    : "neutral"
              }`}
            >
              {data.petTag?.lost_mode
                ? "SOS · დაკარგულია!"
                : data.petTag?.active
                  ? "აქტიურია"
                  : "არ არის დაყენებული"}
            </span>
          </div>
          <p className="muted">
            შექმენი უნიკალური QR ბარათი {pet.name}-ს საყელოსთვის. დაკარგვის
            შემთხვევაში ნებისმიერი ადამიანი დაასკანერებს კოდს კამერით და
            დაგირეკავს ერთი შეხებით.
          </p>

          {data.petTag ? (
            <div className="collar-tag-preview-row">
              <div className="collar-qr-box">
                <QRCodeSVG
                  key={data.petTag.id}
                  ref={qrSvgRef}
                  value={buildPublicTagUrl(data.petTag.id)}
                  size={144}
                  level="M"
                  marginSize={2}
                  title={`${pet.name} QR საყელო`}
                />
              </div>
              <div className="collar-tag-meta">
                <strong>
                  {pet.name} · {data.petTag.owner_name}
                </strong>
                <span>{data.petTag.emergency_phone}</span>
                {data.petTag.city && <small>{data.petTag.city}</small>}
                <small className="collar-tag-id-line">
                  ინდივიდუალური კოდი: #{data.petTag.id.slice(0, 8)}
                </small>
                {isPrivatePreviewHost() && (
                  <small className="collar-public-hint">
                    ლოკალურ მისამართზე ტელეფონით სკანირებისთვის საჭიროა
                    გამოქვეყნებული მისამართი: {buildPublicTagUrl(data.petTag.id)}
                  </small>
                )}
                <div className="collar-tag-buttons">
                  <Button
                    type="button"
                    variant="primary"
                    onClick={() => void handleDownloadTagCard()}
                  >
                    <Download size={15} />
                    QR ბარათი (PNG)
                  </Button>
                  <Button
                    type="button"
                    variant={data.petTag.lost_mode ? "danger" : "secondary"}
                    busy={tagBusy}
                    onClick={() => void handleQuickLostToggle()}
                  >
                    <AlertTriangle size={15} />
                    {data.petTag.lost_mode
                      ? "SOS გამორთვა"
                      : "დაკარგვის რეჟიმი"}
                  </Button>
                </div>
                <div className="collar-tag-links">
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setTagError("");
                      setTagNotice("");
                      setTagModalOpen(true);
                    }}
                  >
                    <Pencil size={14} />
                    მონაცემების რედაქტირება
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => void handleCopyTagLink()}
                  >
                    {copiedTag ? <Check size={14} /> : <Copy size={14} />}
                    {copiedTag ? "კოპირებულია" : "ბმულის კოპირება"}
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => onPreviewTag(data.petTag!.id)}
                  >
                    <ExternalLink size={14} />
                    საჯარო ბარათის ნახვა
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="passport-card-actions">
              <Button
                type="button"
                variant="terracotta"
                onClick={() => {
                  setTagError("");
                  setTagNotice("");
                  setTagActive(true);
                  setTagLostMode(false);
                  setTagModalOpen(true);
                }}
              >
                <QrCode size={17} />
                QR საყელოს გააქტიურება
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => {
                  setTagError("");
                  setTagNotice("");
                  setTagActive(true);
                  setTagLostMode(true);
                  setTagModalOpen(true);
                }}
              >
                <AlertTriangle size={16} />
                SOS · ცხოველი დაიკარგა
              </Button>
            </div>
          )}
          {tagError && !tagModalOpen && <ErrorNotice message={tagError} />}
          {tagNotice && !tagModalOpen && (
            <p className="success-notice" role="status">
              {tagNotice}
            </p>
          )}
        </section>

        <section className="card security-lock-card">
          <div className="card-heading">
            <div>
              <span className="eyebrow">უსაფრთხოება</span>
              <h2>Face ID და პირადი კოდი</h2>
            </div>
            <span className={`badge ${lockConfig ? "sage" : "neutral"}`}>
              {lockConfig ? <Lock size={13} /> : <Unlock size={13} />}
              {lockConfig
                ? `აქტიური (${lockConfig.pinLength}-ნიშნა${lockConfig.biometricEnabled ? " + Face ID" : ""})`
                : "გამორთულია"}
            </span>
          </div>
          <p className="muted">
            დააყენე შენთვის სასურველი 4-დან 8 ციფრამდე კოდი და სურვილისამებრ
            მიაბი Face ID / Touch ID აპლიკაციის დასაცავად.
          </p>

          <form
            className="form-stack security-pin-form"
            onSubmit={(event) => void handleSavePin(event)}
          >
            <fieldset disabled={lockBusy}>
              <div className="form-columns">
                <label className="field">
                  {lockConfig ? "ახალი კოდი (4–8 ციფრი)" : "სასურველი კოდი (4–8 ციფრი)"}
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={8}
                    value={pinDraft}
                    onChange={(event) =>
                      setPinDraft(event.target.value.replace(/\D/g, ""))
                    }
                    placeholder="მაგ: 2580"
                  />
                </label>
                <label className="field">
                  გაიმეორე კოდი
                  <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={8}
                    value={pinConfirm}
                    onChange={(event) =>
                      setPinConfirm(event.target.value.replace(/\D/g, ""))
                    }
                    placeholder="გაიმეორე ციფრები"
                  />
                </label>
              </div>
            </fieldset>
            <div className="security-actions-row">
              <Button type="submit" variant="primary" busy={lockBusy}>
                <KeyRound size={16} />
                {lockConfig ? "კოდის შეცვლა" : "კოდის დაყენება"}
              </Button>
              {lockConfig && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={lockBusy}
                  onClick={onLockNow}
                >
                  <Lock size={15} />
                  დაბლოკვა ახლავე
                </Button>
              )}
            </div>
          </form>

          {lockConfig && (
            <div className="security-toggles">
              <div className="security-row">
                <div>
                  <strong>
                    <FaceId size={16} /> Face ID / Touch ID განბლოკვა
                  </strong>
                  <small>
                    {bioSupported === false
                      ? "ამ გარემოში ბიომეტრიული სენსორი მიუწვდომელია — შეგიძლია გახსნა ცალკე Safari/Chrome-ში ან გამოიყენო კოდი."
                      : "გამოიყენე მოწყობილობის Face ID ან თითის ანაბეჭდი სწრაფი გახსნისთვის."}
                  </small>
                </div>
                <Button
                  type="button"
                  variant={lockConfig.biometricEnabled ? "danger" : "secondary"}
                  busy={lockBusy}
                  onClick={() => void handleToggleBiometric()}
                >
                  <FaceId size={16} />
                  {lockConfig.biometricEnabled ? "გამორთვა" : "Face ID ჩართვა"}
                </Button>
              </div>

              <label className="security-check-row">
                <input
                  type="checkbox"
                  checked={lockConfig.autoLock}
                  onChange={(event) =>
                    handleToggleAutoLock(event.target.checked)
                  }
                />
                <span>
                  <strong>ავტომატური დაბლოკვა</strong>
                  <small>მოითხოვს კოდს ან Face ID-ს აპლიკაციის გახსნისას</small>
                </span>
              </label>

              <button
                type="button"
                className="text-link danger-text"
                onClick={handleRemoveLock}
              >
                <Trash2 size={14} />
                დაბლოკვის სრულად გამორთვა
              </button>
            </div>
          )}

          {lockError && <ErrorNotice message={lockError} />}
          {lockSaved && (
            <p className="success-notice" role="status">
              {lockSaved}
            </p>
          )}
        </section>

        <section className="card account-card">
          <div className="card-heading">
            <h2>შენი ანგარიში</h2>
            <span className="badge sage">
              <ShieldCheck size={13} />
              ელფოსტა დადასტურებულია
            </span>
          </div>
          <form
            className="form-stack"
            onSubmit={(event) => void updateProfile(event)}
          >
            <fieldset disabled={busy}>
              <label className="field">
                როგორ მოგმართოთ?
                <input
                  name="display_name"
                  value={displayNameDraft}
                  onChange={(event) => {
                    setDisplayNameDraft(event.target.value);
                    if (saved) setSaved(false);
                  }}
                  maxLength={100}
                  autoComplete="given-name"
                  placeholder="შენი სახელი"
                />
              </label>
              <label className="field">
                ელფოსტა
                <input type="email" value={user.email || ""} readOnly />
              </label>
            </fieldset>
            {error && !deleting && <ErrorNotice message={error} />}
            {saved && (
              <p className="success-notice" role="status">
                შენახულია.
              </p>
            )}
            <div className="account-actions">
              <Button type="submit" busy={busy}>
                შენახვა
                <ArrowRight size={17} />
              </Button>
              <Button
                variant="ghost"
                type="button"
                disabled={busy || walkActive}
                onClick={() => {
                  void logout().catch((cause) => setError(errorMessage(cause)));
                }}
              >
                <LogOut size={16} />
                ანგარიშიდან გასვლა
              </Button>
            </div>
            {walkActive && (
              <p className="field-hint">
                გასვლამდე დაასრულე და შეინახე მიმდინარე სეირნობა.
              </p>
            )}
          </form>
        </section>

        <section className="card profile-data-card">
          <span className="card-icon warm">
            <ShieldCheck size={23} />
          </span>
          <h2>შენი ინფორმაცია შენ გეკუთვნის.</h2>
          <p>
            ფოტოები და ჩანაწერები შენს ანგარიშზეა მიბმული. მეგობრის წაშლისას
            მისი ჯანმრთელობის ისტორია, მოგონებები, ვაუჩერები და სეირნობებიც
            წაიშლება.
          </p>
          <Button
            variant="ghost"
            className="danger-text"
            disabled={walkActive}
            onClick={() => {
              setDeleting(true);
              setError("");
            }}
          >
            <Trash2 size={16} />
            მეგობრისა და მისი მონაცემების წაშლა
          </Button>
        </section>
      </div>

      {passportOpen && (
        <Dialog
          title={`${pet.name} — ციფრული პასპორტი`}
          wide
          onClose={() => setPassportOpen(false)}
        >
          <div className="cv-toolbar">
            <Button
              type="button"
              variant="primary"
              busy={pdfBusy}
              onClick={() => void handleDownloadPdf()}
            >
              <Download size={16} />
              PDF-ად გადმოწერა
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => window.print()}
            >
              ბეჭდვა
            </Button>
          </div>
          {pdfError && <ErrorNotice message={pdfError} />}
          <div className="cv-paper" id="pet-passport-paper">
            <header className="cv-header">
              <div className="cv-photo-wrap">
                <Photo path={pet.photo_path} alt={pet.name} />
              </div>
              <div className="cv-title-block">
                <span className="cv-kicker">
                  PETLOG · ელექტრონული პასპორტი
                </span>
                <h2>{pet.name}</h2>
                <p>
                  {pet.breed} · {pet.species === "dog" ? "ძაღლი" : "კატა"} ·{" "}
                  {pet.gender === "female" ? "მდედრი" : "მამრი"}
                </p>
                <small>
                  მფლობელი: {profile?.display_name || user.email} · თარიღი:{" "}
                  {formatDate(today(), true)}
                </small>
              </div>
            </header>

            <div className="cv-info-grid">
              <div>
                <span>ასაკი</span>
                <strong>{ageLabel(pet.birth_date)}</strong>
              </div>
              <div>
                <span>დაბადების თარიღი</span>
                <strong>{formatDate(pet.birth_date, true)}</strong>
              </div>
              <div>
                <span>წონა</span>
                <strong>
                  {Number(pet.weight_kg).toLocaleString("ka-GE")} კგ
                </strong>
              </div>
              <div>
                <span>მიკროჩიპი / ტეგი</span>
                <strong>{pet.microchip || "არ არის მითითებული"}</strong>
              </div>
              <div>
                <span>სულ სეირნობა</span>
                <strong>
                  {totalKm.toFixed(2)} კმ ({completedWalks.length})
                </strong>
              </div>
              <div>
                <span>PawCoins ბალანსი</span>
                <strong>{totalCoins} ქულა</strong>
              </div>
            </div>

            <section className="cv-section">
              <div className="cv-section-head">
                <h3>ვაქცინაციები და პროფილაქტიკა</h3>
                <span>{data.vaccinations.length} ჩანაწერი</span>
              </div>
              {data.vaccinations.length ? (
                <div className="cv-vax-list">
                  {data.vaccinations.map((vax) => (
                    <article key={vax.id} className="cv-vax-item">
                      <div className="cv-vax-top">
                        <div>
                          {vax.vaccine_category && (
                            <span className="cv-vax-cat">
                              {vax.vaccine_category}
                            </span>
                          )}
                          <h4>{vax.name}</h4>
                        </div>
                        <VaccinationBadge due={vax.due_on} />
                      </div>
                      <dl className="cv-vax-meta">
                        <div>
                          <dt>ჩატარების თარიღი</dt>
                          <dd>{formatDate(vax.administered_on, true)}</dd>
                        </div>
                        <div>
                          <dt>შემდეგი აცრა</dt>
                          <dd>
                            {vax.due_on
                              ? formatDate(vax.due_on, true)
                              : "არ არის მითითებული"}
                          </dd>
                        </div>
                        {vax.manufacturer && (
                          <div>
                            <dt>პრეპარატი</dt>
                            <dd>{vax.manufacturer}</dd>
                          </div>
                        )}
                        {vax.batch_number && (
                          <div>
                            <dt>სერიის №</dt>
                            <dd>{vax.batch_number}</dd>
                          </div>
                        )}
                        {vax.veterinarian && (
                          <div>
                            <dt>ვეტერინარი</dt>
                            <dd>{vax.veterinarian}</dd>
                          </div>
                        )}
                        {vax.clinic && (
                          <div>
                            <dt>კლინიკა</dt>
                            <dd>{vax.clinic}</dd>
                          </div>
                        )}
                      </dl>
                      {vax.notes && <p className="cv-note">{vax.notes}</p>}
                    </article>
                  ))}
                </div>
              ) : (
                <p className="cv-empty">ვაქცინაციის ჩანაწერები ჯერ არ არის.</p>
              )}
            </section>

            <section className="cv-section">
              <div className="cv-section-head">
                <h3>ვეტერინარები და კლინიკები</h3>
                <span>{data.vets.length} კონტაქტი</span>
              </div>
              {data.vets.length ? (
                <div className="cv-vet-list">
                  {data.vets.map((vet) => (
                    <div key={vet.id} className="cv-vet-item">
                      <strong>{vet.name}</strong>
                      <span>
                        {[vet.clinic, vet.phone, vet.address]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {vet.notes && <small>{vet.notes}</small>}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="cv-empty">ვეტერინარის კონტაქტები ჯერ არ არის.</p>
              )}
            </section>

            {data.treatments.length > 0 && (
              <section className="cv-section">
                <div className="cv-section-head">
                  <h3>პარაზიტებისგან დაცვა და წამლები</h3>
                  <span>{data.treatments.length} ჩანაწერი</span>
                </div>
                <div className="cv-vet-list">
                  {data.treatments.map((tr) => (
                    <div key={tr.id} className="cv-vet-item">
                      <strong>{tr.name}</strong>
                      <span>
                        {[
                          tr.dosage,
                          `მიცემულია: ${formatDate(tr.administered_on, true)}`,
                          tr.next_due_on
                            ? `შემდეგი: ${formatDate(tr.next_due_on, true)}`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {tr.notes && <small>{tr.notes}</small>}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </Dialog>
      )}

      {tagModalOpen && (
        <Dialog
          title={`${pet.name} — დამცავი QR საყელო`}
          wide
          busy={tagBusy}
          onClose={() => setTagModalOpen(false)}
        >
          <form
            className="form-stack"
            onSubmit={(event) => void handleSaveTag(event)}
          >
            <p className="modal-description">
              საჯარო QR გვერდზე გამოჩნდება მხოლოდ აქ მითითებული საკონტაქტო
              მონაცემები. შენი პირადი ჩანაწერები და მისამართი დაფარული რჩება.
            </p>
            <fieldset disabled={tagBusy}>
              <div className="form-columns">
                <label className="field">
                  პატრონის სახელი
                  <input
                    value={tagOwnerName}
                    onChange={(event) => setTagOwnerName(event.target.value)}
                    required
                    maxLength={100}
                    pattern=".*\S.*"
                    placeholder="მაგ: მარიამი"
                  />
                </label>
                <label className="field">
                  საკონტაქტო ტელეფონი
                  <input
                    type="tel"
                    inputMode="tel"
                    value={tagPhone}
                    onChange={(event) => setTagPhone(event.target.value)}
                    required
                    maxLength={32}
                    placeholder="+995 599 12 34 56"
                  />
                </label>
              </div>
              <div className="form-columns">
                <label className="field">
                  სათადარიგო ნომერი{" "}
                  <span className="optional">არასავალდებულო</span>
                  <input
                    type="tel"
                    inputMode="tel"
                    value={tagAltPhone}
                    onChange={(event) => setTagAltPhone(event.target.value)}
                    maxLength={32}
                    placeholder="ოჯახის წევრის ნომერი"
                  />
                </label>
                <label className="field">
                  ქალაქი / უბანი{" "}
                  <span className="optional">არასავალდებულო</span>
                  <input
                    value={tagCity}
                    onChange={(event) => setTagCity(event.target.value)}
                    maxLength={120}
                    placeholder="მაგ: თბილისი, ვაკე"
                  />
                </label>
              </div>
              <label className="field">
                მნიშვნელოვანი სამედიცინო შენიშვნა / ალერგია{" "}
                <span className="optional">არასავალდებულო</span>
                <textarea
                  rows={2}
                  maxLength={600}
                  value={tagMedical}
                  onChange={(event) => setTagMedical(event.target.value)}
                  placeholder="მაგ: სჭირდება ინსულინი ან არ შეიძლება ქათმის ხორცი"
                />
              </label>
              <label className="field">
                დამატებითი შეტყობინება / ჯილდო მპოვნელისთვის{" "}
                <span className="optional">არასავალდებულო</span>
                <input
                  maxLength={300}
                  value={tagReward}
                  onChange={(event) => setTagReward(event.target.value)}
                  placeholder="მაგ: მპოვნელს ელოდება მადლიერება და ჯილდო"
                />
              </label>
              <label className="security-check-row">
                <input
                  type="checkbox"
                  checked={tagActive}
                  onChange={(event) => setTagActive(event.target.checked)}
                />
                <span>
                  <strong>QR ბარათი აქტიურია</strong>
                  <small>საყელოს დასკანერებისას გაიხსნება საჯარო ბარათი</small>
                </span>
              </label>
              <label className="security-check-row">
                <input
                  type="checkbox"
                  checked={tagLostMode}
                  onChange={(event) => {
                    setTagLostMode(event.target.checked);
                    if (event.target.checked) setTagActive(true);
                  }}
                />
                <span>
                  <strong>SOS · დაკარგვის რეჟიმი</strong>
                  <small>
                    აჩვენებს წითელ საგანგებო გაფრთხილებას ბარათის თავში
                  </small>
                </span>
              </label>
            </fieldset>
            {tagError && <ErrorNotice message={tagError} />}
            {tagNotice && (
              <p className="success-notice" role="status">
                {tagNotice}
              </p>
            )}
            <div className="modal-actions">
              {data.petTag && (
                <Button
                  type="button"
                  variant="danger"
                  disabled={tagBusy}
                  onClick={() => void handleDeleteTag()}
                >
                  <Trash2 size={15} />
                  წაშლა
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                disabled={tagBusy}
                onClick={() => setTagModalOpen(false)}
              >
                დახურვა
              </Button>
              <Button type="submit" busy={tagBusy}>
                შენახვა
                <ArrowRight size={17} />
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {editing && (
        <Dialog
          title="პროფილის რედაქტირება"
          wide
          onClose={() => setEditing(false)}
        >
          <PetWizard
            existing={pet}
            primaryVet={data.vets[0]}
            ownerEmail={user.email}
            onCancel={() => setEditing(false)}
            onSaved={async (updated) => {
              await onPetSaved(updated);
              setEditing(false);
            }}
          />
        </Dialog>
      )}
      {deleting && (
        <Dialog
          title="მეგობრის მონაცემების წაშლა"
          onClose={() => setDeleting(false)}
          busy={busy}
        >
          <p className="modal-description">
            წაიშლება {pet.name}-ს პროფილი და მასთან დაკავშირებული ყველა
            ჩანაწერი. მოქმედების დაბრუნება შეუძლებელია.
          </p>
          <label className="field">
            დასადასტურებად ჩაწერე მეგობრის სახელი: {pet.name}
            <input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              disabled={busy}
              autoComplete="off"
            />
          </label>
          {error && <ErrorNotice message={error} />}
          <div className="modal-actions">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => setDeleting(false)}
            >
              გაუქმება
            </Button>
            <Button
              variant="danger"
              busy={busy}
              disabled={confirmation !== pet.name || walkActive}
              onClick={() => void removePet()}
            >
              მონაცემების წაშლა
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
