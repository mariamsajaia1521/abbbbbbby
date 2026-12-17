import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  enableBiometric,
  isBiometricSupported,
  isValidPin,
  markLockPromptCompleted,
  setUserPin,
  verifyBiometric,
  verifyUserPin,
  type AppLockConfig,
} from "./appLock";
import { FaceId, KeyRound, Lock, LogOut } from "./components/icons";
import { Brand, Button, Dialog, ErrorNotice, Photo } from "./components/UI";
import { errorMessage } from "./firebase";
import type { Pet } from "./types";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function LockScreen({
  uid,
  config,
  pet,
  onUnlock,
  onLogout,
}: {
  uid: string;
  config: AppLockConfig;
  pet?: Pet;
  onUnlock: () => void;
  onLogout: () => Promise<void>;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shake, setShake] = useState(false);
  const biometricAttemptedRef = useRef(false);

  const attemptBiometric = useCallback(async () => {
    if (!config.biometricEnabled || busy) return;
    setBusy(true);
    setError("");
    try {
      const ok = await verifyBiometric(uid);
      if (ok) {
        onUnlock();
        return;
      }
    } catch (cause) {
      const raw = cause instanceof Error ? cause.message : "";
      setError(raw.replace(/^USER:/, "") || "Face ID ვერ დადასტურდა. შეიყვანე კოდი.");
    } finally {
      setBusy(false);
    }
  }, [config.biometricEnabled, busy, uid, onUnlock]);

  useEffect(() => {
    if (config.biometricEnabled && !biometricAttemptedRef.current) {
      biometricAttemptedRef.current = true;
      void attemptBiometric();
    }
  }, [config.biometricEnabled, attemptBiometric]);

  const checkPin = useCallback(
    async (candidate: string) => {
      if (busy) return;
      setBusy(true);
      setError("");
      try {
        const ok = await verifyUserPin(uid, candidate);
        if (ok) {
          setPin("");
          onUnlock();
          return;
        }
        setPin("");
        setError("კოდი არასწორია. სცადე თავიდან.");
        setShake(true);
        setTimeout(() => setShake(false), 450);
      } catch (cause) {
        setPin("");
        const raw = cause instanceof Error ? cause.message : "";
        setError(raw.replace(/^USER:/, "") || "კოდის შემოწმება ვერ მოხერხდა.");
      } finally {
        setBusy(false);
      }
    },
    [busy, uid, onUnlock],
  );

  const pushDigit = useCallback(
    (digit: string) => {
      if (busy) return;
      setError("");
      setPin((prev) => {
        if (prev.length >= config.pinLength) return prev;
        const next = prev + digit;
        if (next.length === config.pinLength) {
          void checkPin(next);
        }
        return next;
      });
    },
    [busy, config.pinLength, checkPin],
  );

  const popDigit = useCallback(() => {
    if (busy) return;
    setError("");
    setPin((prev) => prev.slice(0, -1));
  }, [busy]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        pushDigit(event.key);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        popDigit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pushDigit, popDigit]);

  return (
    <div
      className="lock-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="აპლიკაციის განბლოკვა"
    >
      <div className="lock-card">
        <div className="lock-brand">
          <Brand light />
        </div>
        <div className="lock-avatar-wrap">
          {pet ? (
            <Photo path={pet.photo_path} alt={pet.name} className="lock-pet-photo" />
          ) : (
            <span className="lock-badge-icon">
              <Lock size={26} />
            </span>
          )}
          <span className="lock-mini-badge" aria-hidden="true">
            <Lock size={14} />
          </span>
        </div>
        <h1>აპლიკაცია დაცულია</h1>
        <p className="lock-subtitle">
          შეიყვანე შენი {config.pinLength}-ნიშნა კოდი
          {config.biometricEnabled ? " ან განბლოკე Face ID-ით" : ""}
        </p>

        <div
          className={`pin-dots ${shake ? "pin-shake" : ""}`}
          aria-label={`შეყვანილია ${pin.length} ციფრი ${config.pinLength}-დან`}
        >
          {Array.from({ length: config.pinLength }).map((_, idx) => (
            <span key={idx} className={idx < pin.length ? "filled" : ""} />
          ))}
        </div>

        {error && <ErrorNotice message={error} />}

        <div className="keypad-grid" role="group" aria-label="ციფრული კლავიატურა">
          {DIGITS.map((digit) => (
            <button
              key={digit}
              type="button"
              className="keypad-btn"
              disabled={busy}
              onClick={() => pushDigit(digit)}
            >
              {digit}
            </button>
          ))}
          {config.biometricEnabled ? (
            <button
              type="button"
              className="keypad-btn keypad-action"
              disabled={busy}
              onClick={() => void attemptBiometric()}
              aria-label="Face ID-ით განბლოკვა"
              title="Face ID-ით განბლოკვა"
            >
              <FaceId size={22} />
            </button>
          ) : (
            <span aria-hidden="true" />
          )}
          <button
            type="button"
            className="keypad-btn"
            disabled={busy}
            onClick={() => pushDigit("0")}
          >
            0
          </button>
          <button
            type="button"
            className="keypad-btn keypad-action"
            disabled={busy || !pin.length}
            onClick={popDigit}
            aria-label="ბოლო ციფრის წაშლა"
          >
            ⌫
          </button>
        </div>

        {config.biometricEnabled && (
          <Button
            type="button"
            variant="secondary"
            busy={busy}
            className="full-width"
            onClick={() => void attemptBiometric()}
          >
            <FaceId size={18} />
            Face ID-ით განბლოკვა
          </Button>
        )}

        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => void onLogout()}
        >
          <LogOut size={15} />
          ანგარიშიდან გასვლა
        </Button>
      </div>
    </div>
  );
}

export function AppLockSetupDialog({
  uid,
  userLabel,
  existingConfig,
  onConfigured,
  onClose,
}: {
  uid: string;
  userLabel: string;
  existingConfig: AppLockConfig | null;
  onConfigured: (config: AppLockConfig, biometricActive: boolean) => void;
  onClose: () => void;
}) {
  const [pin, setPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pinSaved, setPinSaved] = useState(Boolean(existingConfig));
  const [bioSupported, setBioSupported] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    void isBiometricSupported().then((supported) => {
      if (active) setBioSupported(supported);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");

    let activeConfig = existingConfig;
    if (!pinSaved || pin.trim() || confirmPin.trim()) {
      const cleanPin = pin.trim();
      const cleanConfirm = confirmPin.trim();
      if (!isValidPin(cleanPin)) {
        setError("კოდი უნდა შედგებოდეს 4-დან 8 ციფრამდე (მხოლოდ ციფრები).");
        return;
      }
      if (cleanPin !== cleanConfirm) {
        setError("შეყვანილი კოდები არ ემთხვევა ერთმანეთს.");
        return;
      }
      setBusy(true);
      try {
        activeConfig = await setUserPin(uid, cleanPin);
        setPinSaved(true);
        markLockPromptCompleted(uid);
      } catch (cause) {
        setError(errorMessage(cause));
        setBusy(false);
        return;
      }
    } else {
      setBusy(true);
    }

    if (!activeConfig) {
      setBusy(false);
      return;
    }

    if (bioSupported === false) {
      setBusy(false);
      onConfigured(activeConfig, false);
      onClose();
      return;
    }

    try {
      const bioConfig = await enableBiometric(uid, userLabel);
      markLockPromptCompleted(uid);
      onConfigured(bioConfig, true);
      onClose();
    } catch (cause) {
      onConfigured(activeConfig, false);
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function skipForNow() {
    if (busy) return;
    markLockPromptCompleted(uid);
    onClose();
  }

  return (
    <Dialog
      title="Face ID და პირადი კოდი"
      onClose={skipForNow}
      busy={busy}
    >
      <div className="faceid-setup-hero">
        <span className="faceid-setup-icon" aria-hidden="true">
          <FaceId size={25} />
        </span>
        <div>
          <strong>დაიცავი შენი მეგობრის სივრცე</strong>
          <p>
            დააყენე 4–8 ციფრიანი კოდი და ერთი დაჭერით ჩართე Face ID / Touch ID
            აპლიკაციის დასაცავად.
          </p>
        </div>
      </div>

      <form className="form-stack" onSubmit={(event) => void handleSubmit(event)}>
        <fieldset disabled={busy}>
          <div className="form-columns">
            <label className="field">
              სასურველი კოდი (4–8 ციფრი)
              <input
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                required={!pinSaved}
                value={pin}
                onChange={(event) =>
                  setPin(event.target.value.replace(/\D/g, ""))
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
                required={!pinSaved}
                value={confirmPin}
                onChange={(event) =>
                  setConfirmPin(event.target.value.replace(/\D/g, ""))
                }
                placeholder="გაიმეორე ციფრები"
              />
            </label>
          </div>
        </fieldset>

        {bioSupported === false && (
          <p className="field-hint">
            ამ ფანჯარაში Face ID სენსორი მიუწვდომელია — შეგიძლია დააყენო პირადი
            კოდი ახლავე, ხოლო Safari/Chrome-ში გახსნისას Face ID-ს ჩართავ
            პროფილიდან.
          </p>
        )}

        {pinSaved && !error && (
          <p className="success-notice" role="status">
            პირადი კოდი უკვე შენახულია.
          </p>
        )}

        {error && <ErrorNotice message={error} />}

        <div className="modal-actions">
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={skipForNow}
          >
            {pinSaved ? "კოდით გაგრძელება" : "მოგვიანებით"}
          </Button>
          <Button type="submit" variant="primary" busy={busy}>
            {bioSupported === false ? (
              <>
                <KeyRound size={16} />
                პირადი კოდის დაყენება
              </>
            ) : (
              <>
                <FaceId size={17} />
                {pinSaved
                  ? "Face ID-ის ჩართვა"
                  : "კოდის დაყენება და Face ID"}
              </>
            )}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
