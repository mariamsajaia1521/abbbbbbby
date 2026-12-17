export type AppLockConfig = {
  salt: string;
  pinHash: string;
  pinLength: number;
  biometricEnabled: boolean;
  credentialId: string | null;
  rpId?: string | null;
  autoLock: boolean;
  updatedAt: string;
};

const STORAGE_PREFIX = "petlog.applock.";
const PROMPT_PREFIX = "petlog.applock.prompted.";

function storageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid}`;
}

export function hasLockPromptCompleted(uid: string): boolean {
  if (!uid || typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(`${PROMPT_PREFIX}${uid}`) === "1";
  } catch {
    return false;
  }
}

export function markLockPromptCompleted(uid: string): void {
  if (!uid || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${PROMPT_PREFIX}${uid}`, "1");
  } catch {
    // ignore storage quota errors
  }
}

export function clearLockPromptCompleted(uid: string): void {
  if (!uid || typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(`${PROMPT_PREFIX}${uid}`);
  } catch {
    // ignore storage errors
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function toBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 ? "=".repeat(4 - (base64.length % 4)) : "";
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function isEmbeddedFrame(): boolean {
  return typeof window !== "undefined" && window.self !== window.top;
}

function isWebAuthnPolicyAllowed(): boolean {
  if (typeof document === "undefined") return false;
  const policy = (
    document as unknown as {
      permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
    }
  ).permissionsPolicy;
  if (policy && typeof policy.allowsFeature === "function") {
    try {
      if (!policy.allowsFeature("publickey-credentials-get")) {
        return false;
      }
      if (!policy.allowsFeature("publickey-credentials-create")) {
        return false;
      }
    } catch {
      // Ignore unknown feature names in older browsers
    }
  }
  return true;
}

function hasWebAuthnBasics(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials?.create === "function" &&
    typeof navigator.credentials?.get === "function"
  );
}

async function sha256Hex(value: string): Promise<string> {
  if (typeof window === "undefined" || !window.crypto?.subtle) {
    throw new Error("USER:ბრაუზერი ვერ უზრუნველყოფს კოდის დაშიფვრას (საჭიროა HTTPS).");
  }
  const encoded = new TextEncoder().encode(value);
  const digest = await window.crypto.subtle.digest("SHA-256", encoded);
  return bytesToHex(new Uint8Array(digest));
}

export function loadLockConfig(uid: string): AppLockConfig | null {
  if (!uid || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(storageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    if (
      typeof parsed.salt !== "string" ||
      typeof parsed.pinHash !== "string" ||
      typeof parsed.pinLength !== "number"
    ) {
      return null;
    }
    return {
      salt: parsed.salt,
      pinHash: parsed.pinHash,
      pinLength: Math.min(8, Math.max(4, parsed.pinLength)),
      biometricEnabled: Boolean(parsed.biometricEnabled && parsed.credentialId),
      credentialId:
        typeof parsed.credentialId === "string" ? parsed.credentialId : null,
      rpId: typeof parsed.rpId === "string" ? parsed.rpId : null,
      autoLock: parsed.autoLock !== false,
      updatedAt: String(parsed.updatedAt || ""),
    };
  } catch {
    return null;
  }
}

function saveLockConfig(uid: string, config: AppLockConfig): void {
  window.localStorage.setItem(storageKey(uid), JSON.stringify(config));
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export async function setUserPin(
  uid: string,
  pin: string,
): Promise<AppLockConfig> {
  if (!isValidPin(pin)) {
    throw new Error("USER:კოდი უნდა შედგებოდეს 4-დან 8 ციფრამდე.");
  }
  const existing = loadLockConfig(uid);
  const saltBytes = new Uint8Array(16);
  window.crypto.getRandomValues(saltBytes);
  const salt = bytesToHex(saltBytes);
  const pinHash = await sha256Hex(`${salt}:${pin}`);
  const next: AppLockConfig = {
    salt,
    pinHash,
    pinLength: pin.length,
    biometricEnabled: existing?.biometricEnabled || false,
    credentialId: existing?.credentialId || null,
    rpId: existing?.rpId || null,
    autoLock: existing ? existing.autoLock : true,
    updatedAt: new Date().toISOString(),
  };
  saveLockConfig(uid, next);
  return next;
}

export async function verifyUserPin(uid: string, pin: string): Promise<boolean> {
  const config = loadLockConfig(uid);
  if (!config) return false;
  const candidate = await sha256Hex(`${config.salt}:${pin}`);
  return candidate === config.pinHash;
}

export function setAutoLock(uid: string, enabled: boolean): AppLockConfig | null {
  const existing = loadLockConfig(uid);
  if (!existing) return null;
  const next: AppLockConfig = {
    ...existing,
    autoLock: enabled,
    updatedAt: new Date().toISOString(),
  };
  saveLockConfig(uid, next);
  return next;
}

export function disableBiometric(uid: string): AppLockConfig | null {
  const existing = loadLockConfig(uid);
  if (!existing) return null;
  const next: AppLockConfig = {
    ...existing,
    biometricEnabled: false,
    credentialId: null,
    rpId: null,
    updatedAt: new Date().toISOString(),
  };
  saveLockConfig(uid, next);
  return next;
}

export function disableAppLock(uid: string): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(storageKey(uid));
}

export async function isBiometricSupported(): Promise<boolean> {
  if (!hasWebAuthnBasics() || !isWebAuthnPolicyAllowed()) {
    return false;
  }
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function enableBiometric(
  uid: string,
  userLabel: string,
): Promise<AppLockConfig> {
  const existing = loadLockConfig(uid);
  if (!existing) {
    throw new Error("USER:Face ID-ის ჩასართავად ჯერ დააყენე შენი სასურველი კოდი.");
  }
  if (!hasWebAuthnBasics() || !isWebAuthnPolicyAllowed()) {
    throw new Error(
      isEmbeddedFrame()
        ? "USER:ბრაუზერის პრევიუ ფანჯარაში Face ID მიუწვდომელია. გახსენი აპლიკაცია ცალკე Safari/Chrome-ში."
        : "USER:ამ მოწყობილობაზე ან ბრაუზერში Face ID / Touch ID არ არის მხარდაჭერილი.",
    );
  }
  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);
    const userIdBytes = new TextEncoder().encode(uid.slice(0, 64));
    const rpId = window.location.hostname;
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: "PetLog",
          id: rpId,
        },
        user: {
          id: userIdBytes,
          name: userLabel || "petlog-user",
          displayName: userLabel || "PetLog",
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "preferred",
        },
        timeout: 60_000,
        attestation: "none",
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      throw new Error("USER:Face ID რეგისტრაცია ვერ დასრულდა.");
    }

    const next: AppLockConfig = {
      ...existing,
      biometricEnabled: true,
      credentialId: toBase64Url(credential.rawId),
      rpId,
      updatedAt: new Date().toISOString(),
    };
    saveLockConfig(uid, next);
    return next;
  } catch (cause) {
    if (cause instanceof Error && cause.message.startsWith("USER:")) throw cause;
    const domName = cause instanceof DOMException ? cause.name : "";
    if (domName === "NotAllowedError" || domName === "SecurityError") {
      throw new Error(
        isEmbeddedFrame()
          ? "USER:პრევიუ ფანჯარაში Face ID დაბლოკილია. გახსენი აპლიკაცია ცალკე Safari-ში ან Chrome-ში, თუმცა კოდი აქაც იმუშავებს."
          : "USER:Face ID დადასტურება გაუქმდა ან ბრაუზერმა მოითხოვა ხელახალი შეხება. დააჭირე „Face ID-ის ჩართვა“-ს.",
      );
    }
    throw new Error("USER:Face ID ვერ ჩაირთო. შეგიძლია გამოიყენო შენი არჩეული კოდი.");
  }
}

export async function verifyBiometric(uid: string): Promise<boolean> {
  const existing = loadLockConfig(uid);
  if (!existing?.biometricEnabled || !existing.credentialId) return false;
  if (!hasWebAuthnBasics() || !isWebAuthnPolicyAllowed()) {
    throw new Error(
      isEmbeddedFrame()
        ? "USER:პრევიუ ფანჯარაში Face ID შეზღუდულია. განბლოკე კოდით ან გახსენი აპი ცალკე ბრაუზერში."
        : "USER:Face ID ამ გარემოში მიუწვდომელია. შეიყვანე კოდი.",
    );
  }
  const currentRpId = window.location.hostname;
  if (existing.rpId && existing.rpId !== currentRpId) {
    throw new Error(
      "USER:Face ID სხვა მისამართზე იყო ჩართული. განბლოკე კოდით და თავიდან ჩართე Face ID პროფილიდან.",
    );
  }
  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: currentRpId,
        allowCredentials: [
          {
            type: "public-key",
            id: fromBase64Url(existing.credentialId),
            transports: ["internal"],
          },
        ],
        userVerification: "required",
        timeout: 60_000,
      },
    });
    return Boolean(assertion);
  } catch (cause) {
    const domName = cause instanceof DOMException ? cause.name : "";
    if (domName === "NotAllowedError") {
      throw new Error(
        isEmbeddedFrame()
          ? "USER:პრევიუ ფანჯარაში Face ID დაბლოკილია. განბლოკე კოდით ან გახსენი აპი ცალკე ბრაუზერში."
          : "USER:Face ID ვერ დადასტურდა ან გაუქმდა. სცადე თავიდან ან შეიყვანე კოდი.",
      );
    }
    if (domName === "SecurityError") {
      throw new Error(
        isEmbeddedFrame()
          ? "USER:პრევიუ ფანჯარაში Face ID შეზღუდულია. განბლოკე კოდით ან გახსენი აპი ცალკე ბრაუზერში."
          : "USER:Face ID მიუწვდომელია. შეიყვანე კოდი.",
      );
    }
    throw new Error("USER:Face ID ვერ დადასტურდა. შეიყვანე კოდი.");
  }
}
