import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
  type Unsubscribe,
} from "firebase/firestore";
import { ageLabel, ageMonths } from "./dates";
import { routeDistance } from "./domain";
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
} from "./firebase";
import type {
  Booth,
  Memory,
  Mood,
  Pet,
  PetData,
  PetInput,
  PetTag,
  Profile,
  RoutePoint,
  SosAlert,
  Treatment,
  TreatmentKind,
  Vaccination,
  VetContact,
  Voucher,
  WalkSession,
} from "./types";

const mediaCache = new Map<string, string>();

function newId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function ownerId(): string {
  const user = auth.currentUser;
  if (!user) throw new Error("USER:ჯერ შედი შენს ანგარიშში.");
  if (!user.emailVerified)
    throw new Error("USER:ჯერ დაადასტურე შენი ელფოსტა.");
  return user.uid;
}

function toIso(value: unknown): string {
  if (typeof value === "string") return value;
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as Timestamp).toDate === "function"
  ) {
    return (value as Timestamp).toDate().toISOString();
  }
  return new Date().toISOString();
}

async function loadImageFromFile(
  file: File,
): Promise<{
  width: number;
  height: number;
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void;
  dispose: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        dispose: () => bitmap.close(),
      };
    } catch {
      // Fall back to HTMLImageElement for iOS/Safari image formats
    }
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Image load failed"));
      el.src = objectUrl;
    });
    return {
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      dispose: () => URL.revokeObjectURL(objectUrl),
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function compressPhoto(file: File): Promise<string> {
  const isImageMime =
    !file.type ||
    file.type.startsWith("image/") ||
    /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name);
  if (!isImageMime || file.size > 20 * 1024 * 1024 || file.size === 0) {
    throw new Error("USER:აირჩიე ფოტო (JPG, PNG, WebP ან iPhone ფოტო), მაქსიმუმ 20 მბ.");
  }

  let source: Awaited<ReturnType<typeof loadImageFromFile>>;
  try {
    source = await loadImageFromFile(file);
  } catch {
    throw new Error("USER:სურათი ვერ გაიხსნა. აირჩიე სხვა ფოტო (JPG ან PNG).");
  }

  try {
    if (
      source.width <= 0 ||
      source.height <= 0 ||
      source.width * source.height > 64_000_000
    ) {
      throw new Error(
        "USER:ფოტოს ზომა მეტისმეტად დიდია. აირჩიე 64 მეგაპიქსელზე მცირე ფოტო.",
      );
    }
    const maxDim = 960;
    let scale = Math.min(1, maxDim / Math.max(source.width, source.height));
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("USER:სურათის დამუშავება ვერ მოხერხდა.");

    for (const quality of [0.82, 0.7, 0.55, 0.42]) {
      const w = Math.max(1, Math.round(source.width * scale));
      const h = Math.max(1, Math.round(source.height * scale));
      canvas.width = w;
      canvas.height = h;
      ctx.clearRect(0, 0, w, h);
      source.draw(ctx, w, h);
      const webp = canvas.toDataURL("image/webp", quality);
      const out = webp.startsWith("data:image/webp")
        ? webp
        : canvas.toDataURL("image/jpeg", quality);
      if (out.length <= 420_000) return out;
      scale *= 0.8;
    }
    throw new Error("USER:ფოტოს ზომა მეტისმეტად დიდია. სცადე სხვა ფოტო.");
  } finally {
    source.dispose();
  }
}

function isTransientOffline(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  const code =
    typeof error === "object" && error && "code" in error
      ? String((error as { code?: unknown }).code)
      : "";
  return (
    code === "unavailable" || /the client is offline|unavailable/i.test(msg)
  );
}

async function withTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!isTransientOffline(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 600));
    return fn();
  }
}

export async function getPets(): Promise<Pet[]> {
  const owner = ownerId();
  const path = "pets";
  try {
    const snap = await withTransientRetry(() =>
      getDocs(
        query(collection(db, path), where("owner_id", "==", owner), limit(50)),
      ),
    );
    return snap.docs
      .map((item) => {
        const raw = item.data();
        return {
          id: item.id,
          owner_id: String(raw.owner_id),
          name: String(raw.name),
          species: raw.species as Pet["species"],
          gender: raw.gender as Pet["gender"],
          breed: String(raw.breed),
          birth_date: String(raw.birth_date),
          weight_kg: Number(raw.weight_kg),
          microchip: raw.microchip ? String(raw.microchip) : null,
          photo_path: String(raw.photo_path),
          created_at: toIso(raw.createdAt),
        };
      })
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getProfile(): Promise<Profile | null> {
  const owner = ownerId();
  const path = `profiles/${owner}`;
  try {
    const snap = await withTransientRetry(() =>
      getDoc(doc(db, "profiles", owner)),
    );
    if (!snap.exists()) {
      return {
        id: owner,
        display_name: auth.currentUser?.displayName || "",
        created_at: new Date().toISOString(),
      };
    }
    const raw = snap.data();
    return {
      id: snap.id,
      display_name: String(raw.display_name || ""),
      created_at: toIso(raw.createdAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveProfile(displayName: string): Promise<void> {
  const owner = ownerId();
  const path = `profiles/${owner}`;
  const trimmed = displayName.trim().slice(0, 100);
  try {
    const ref = doc(db, "profiles", owner);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        display_name: trimmed,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: owner,
        display_name: trimmed,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function uploadPhoto(
  file: File,
  folder: "pets" | "memories",
): Promise<string> {
  const owner = ownerId();
  const dataUrl = await compressPhoto(file);
  const id = newId();
  const path = `pet_media/${id}`;
  try {
    await setDoc(doc(db, "pet_media", id), {
      owner_id: owner,
      folder,
      dataUrl,
      createdAt: serverTimestamp(),
    });
    mediaCache.set(id, dataUrl);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removePhoto(path: string): Promise<void> {
  if (!path || path.startsWith("https://") || path.startsWith("data:")) return;
  mediaCache.delete(path);
  try {
    await deleteDoc(doc(db, "pet_media", path));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pet_media/${path}`);
  }
}

export async function signedPhoto(path: string): Promise<string> {
  if (!path) throw new Error("Missing photo path");
  if (path.startsWith("https://") || path.startsWith("data:")) return path;
  const cached = mediaCache.get(path);
  if (cached) return cached;
  const docPath = `pet_media/${path}`;
  try {
    const snap = await getDoc(doc(db, "pet_media", path));
    if (!snap.exists()) throw new Error("Photo not found");
    const dataUrl = String(snap.data().dataUrl || "");
    if (!dataUrl) throw new Error("Empty photo");
    mediaCache.set(path, dataUrl);
    return dataUrl;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function savePet(
  input: PetInput,
  file: File | null,
  previous?: Pet,
): Promise<Pet> {
  const owner = ownerId();
  const photoPath = file
    ? await uploadPhoto(file, "pets")
    : previous?.photo_path;
  if (!photoPath) throw new Error("USER:დაამატე შენი მეგობრის რეალური ფოტო.");

  const id = previous?.id || newId();
  const path = `pets/${id}`;
  const cleanFields = {
    name: input.name.trim(),
    species: input.species,
    gender: input.gender,
    breed: input.breed.trim(),
    birth_date: input.birth_date,
    weight_kg: Number(input.weight_kg),
    microchip: input.microchip?.trim() || null,
    photo_path: photoPath,
  };

  try {
    const ref = doc(db, "pets", id);
    if (previous) {
      await updateDoc(ref, {
        ...cleanFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...cleanFields,
        owner_id: owner,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (file && previous?.photo_path && previous.photo_path !== photoPath) {
      await removePhoto(previous.photo_path).catch(() => undefined);
    }
    return {
      id,
      owner_id: owner,
      ...cleanFields,
      created_at: previous?.created_at || new Date().toISOString(),
    };
  } catch (error) {
    if (file) await removePhoto(photoPath).catch(() => undefined);
    handleFirestoreError(
      error,
      previous ? OperationType.UPDATE : OperationType.CREATE,
      path,
    );
  }
}

export async function deletePet(pet: Pet): Promise<void> {
  const owner = ownerId();
  try {
    const [vaxSnap, treatSnap, vetSnap, memSnap, walkSnap, voucherSnap, tagSnap] =
      await Promise.all([
        getDocs(
          query(
            collection(db, "vaccinations"),
            where("owner_id", "==", owner),
            where("pet_id", "==", pet.id),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "treatments"),
            where("owner_id", "==", owner),
            where("pet_id", "==", pet.id),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "vet_contacts"),
            where("owner_id", "==", owner),
            where("pet_id", "==", pet.id),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "memories"),
            where("owner_id", "==", owner),
            where("pet_id", "==", pet.id),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "walk_sessions"),
            where("owner_id", "==", owner),
            where("pet_id", "==", pet.id),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "user_vouchers"),
            where("owner_id", "==", owner),
            where("pet_id", "==", pet.id),
            limit(100),
          ),
        ),
        getDocs(
          query(
            collection(db, "pet_tags"),
            where("owner_id", "==", owner),
            where("pet_id", "==", pet.id),
            limit(10),
          ),
        ),
      ]);
    const mediaPaths = [
      pet.photo_path,
      ...memSnap.docs.map((item) => String(item.data().photo_path || "")),
    ].filter(Boolean);

    await Promise.all([
      ...vaxSnap.docs.map((item) => deleteDoc(item.ref)),
      ...treatSnap.docs.map((item) => deleteDoc(item.ref)),
      ...vetSnap.docs.map((item) => deleteDoc(item.ref)),
      ...memSnap.docs.map((item) => deleteDoc(item.ref)),
      ...walkSnap.docs.map((item) => deleteDoc(item.ref)),
      ...tagSnap.docs.map((item) => deleteDoc(item.ref)),
      ...tagSnap.docs.map((item) =>
        deleteDoc(doc(db, "sos_alerts", item.id)).catch(() => undefined),
      ),
      ...voucherSnap.docs
        .filter((item) => item.data().status === "active")
        .map((item) =>
          updateDoc(item.ref, {
            status: "cancelled",
            updatedAt: serverTimestamp(),
          }).catch(() => undefined),
        ),
    ]);
    await deleteDoc(doc(db, "pets", pet.id));
    await Promise.all(
      mediaPaths.map((mediaPath) =>
        removePhoto(mediaPath).catch(() => undefined),
      ),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pets/${pet.id}`);
  }
}

function mapPetTag(id: string, raw: Record<string, unknown>): PetTag {
  return {
    id,
    owner_id: String(raw.owner_id || ""),
    pet_id: String(raw.pet_id || ""),
    pet_name: String(raw.pet_name || ""),
    species: (raw.species === "cat" ? "cat" : "dog") as Pet["species"],
    breed: String(raw.breed || ""),
    age_text: String(raw.age_text || ""),
    microchip: raw.microchip ? String(raw.microchip) : null,
    owner_name: String(raw.owner_name || ""),
    emergency_phone: String(raw.emergency_phone || ""),
    alt_phone: raw.alt_phone ? String(raw.alt_phone) : null,
    city: String(raw.city || ""),
    medical_note: String(raw.medical_note || ""),
    reward_note: String(raw.reward_note || ""),
    photo_data_url: raw.photo_data_url ? String(raw.photo_data_url) : null,
    active: Boolean(raw.active),
    lost_mode: Boolean(raw.lost_mode),
    created_at: toIso(raw.createdAt),
    updated_at: toIso(raw.updatedAt),
  };
}

export async function getPetData(petId: string): Promise<PetData> {
  const owner = ownerId();
  try {
    const [
      vaxSnap,
      treatSnap,
      vetSnap,
      memSnap,
      walkSnap,
      voucherSnap,
      activeSnap,
      tagSnap,
    ] = await withTransientRetry(() =>
      Promise.all([
        getDocs(
          query(
            collection(db, "vaccinations"),
            where("owner_id", "==", owner),
            where("pet_id", "==", petId),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "treatments"),
            where("owner_id", "==", owner),
            where("pet_id", "==", petId),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "vet_contacts"),
            where("owner_id", "==", owner),
            where("pet_id", "==", petId),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "memories"),
            where("owner_id", "==", owner),
            where("pet_id", "==", petId),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "walk_sessions"),
            where("owner_id", "==", owner),
            where("pet_id", "==", petId),
            limit(200),
          ),
        ),
        getDocs(
          query(
            collection(db, "user_vouchers"),
            where("owner_id", "==", owner),
            where("pet_id", "==", petId),
            limit(100),
          ),
        ),
        getDocs(
          query(
            collection(db, "walk_sessions"),
            where("owner_id", "==", owner),
            where("ended_at", "==", null),
            limit(1),
          ),
        ),
        getDocs(
          query(
            collection(db, "pet_tags"),
            where("owner_id", "==", owner),
            where("pet_id", "==", petId),
            limit(1),
          ),
        ),
      ]),
    );

    const vaccinations: Vaccination[] = vaxSnap.docs
      .map((item) => {
        const raw = item.data();
        return {
          id: item.id,
          owner_id: String(raw.owner_id),
          pet_id: String(raw.pet_id),
          vaccine_category: raw.vaccine_category
            ? String(raw.vaccine_category)
            : "",
          name: String(raw.name),
          manufacturer: raw.manufacturer ? String(raw.manufacturer) : "",
          batch_number: raw.batch_number ? String(raw.batch_number) : "",
          veterinarian: raw.veterinarian ? String(raw.veterinarian) : "",
          administered_on: String(raw.administered_on),
          due_on: raw.due_on ? String(raw.due_on) : null,
          clinic: String(raw.clinic || ""),
          notes: String(raw.notes || ""),
          created_at: toIso(raw.createdAt),
        };
      })
      .sort((a, b) => b.administered_on.localeCompare(a.administered_on));

    const treatments: Treatment[] = treatSnap.docs
      .map((item) => {
        const raw = item.data();
        return {
          id: item.id,
          owner_id: String(raw.owner_id),
          pet_id: String(raw.pet_id),
          kind: (raw.kind === "medication" ? "medication" : "parasite") as TreatmentKind,
          category: String(raw.category || ""),
          name: String(raw.name || ""),
          dosage: String(raw.dosage || ""),
          frequency_days:
            raw.frequency_days !== null && raw.frequency_days !== undefined
              ? Number(raw.frequency_days)
              : null,
          administered_on: String(raw.administered_on),
          next_due_on: raw.next_due_on ? String(raw.next_due_on) : null,
          notes: String(raw.notes || ""),
          created_at: toIso(raw.createdAt),
        };
      })
      .sort((a, b) => {
        if (a.next_due_on && b.next_due_on) {
          return a.next_due_on.localeCompare(b.next_due_on);
        }
        return b.administered_on.localeCompare(a.administered_on);
      });

    const vets: VetContact[] = vetSnap.docs
      .map((item) => {
        const raw = item.data();
        return {
          id: item.id,
          owner_id: String(raw.owner_id),
          pet_id: String(raw.pet_id),
          name: String(raw.name),
          clinic: String(raw.clinic || ""),
          phone: String(raw.phone),
          address: String(raw.address || ""),
          notes: String(raw.notes || ""),
          created_at: toIso(raw.createdAt),
        };
      })
      .sort((a, b) => a.created_at.localeCompare(b.created_at));

    const memories: Memory[] = memSnap.docs
      .map((item) => {
        const raw = item.data();
        return {
          id: item.id,
          owner_id: String(raw.owner_id),
          pet_id: String(raw.pet_id),
          caption: String(raw.caption),
          photo_path: String(raw.photo_path),
          taken_on: String(raw.taken_on),
          created_at: toIso(raw.createdAt),
        };
      })
      .sort((a, b) => b.taken_on.localeCompare(a.taken_on));

    const mapWalk = (
      item: (typeof walkSnap.docs)[number],
    ): WalkSession => {
      const raw = item.data();
      return {
        id: item.id,
        owner_id: String(raw.owner_id),
        pet_id: String(raw.pet_id),
        mood: raw.mood as Mood,
        started_at: String(raw.started_at),
        ended_at: raw.ended_at ? String(raw.ended_at) : null,
        route: Array.isArray(raw.route) ? (raw.route as RoutePoint[]) : [],
        distance_m: Number(raw.distance_m || 0),
        paw_coins: Number(raw.paw_coins || 0),
      };
    };

    const activeWalk = activeSnap.docs[0] ? mapWalk(activeSnap.docs[0]) : null;
    const walks: WalkSession[] = walkSnap.docs
      .map(mapWalk)
      .sort((a, b) => b.started_at.localeCompare(a.started_at));

    const vouchers: Voucher[] = voucherSnap.docs
      .map((item) => {
        const raw = item.data();
        return {
          id: item.id,
          owner_id: String(raw.owner_id),
          pet_id: String(raw.pet_id),
          booth_id: String(raw.booth_id),
          code: String(raw.code),
          status: raw.status as Voucher["status"],
          expires_at: raw.expires_at ? String(raw.expires_at) : null,
          created_at: toIso(raw.createdAt),
        };
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));

    const petTag = tagSnap.docs[0]
      ? mapPetTag(tagSnap.docs[0].id, tagSnap.docs[0].data())
      : null;

    return {
      vaccinations,
      treatments,
      vets,
      memories,
      walks,
      vouchers,
      activeWalk,
      petTag,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `pets/${petId}/data`);
  }
}

export async function getWalk(id: string): Promise<WalkSession> {
  ownerId();
  const path = `walk_sessions/${id}`;
  try {
    const snap = await getDoc(doc(db, "walk_sessions", id));
    if (!snap.exists()) throw new Error("Walk not found");
    const raw = snap.data();
    return {
      id: snap.id,
      owner_id: String(raw.owner_id),
      pet_id: String(raw.pet_id),
      mood: raw.mood as Mood,
      started_at: String(raw.started_at),
      ended_at: raw.ended_at ? String(raw.ended_at) : null,
      route: Array.isArray(raw.route) ? (raw.route as RoutePoint[]) : [],
      distance_m: Number(raw.distance_m || 0),
      paw_coins: Number(raw.paw_coins || 0),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

type HealthInput = Omit<Vaccination, "id" | "owner_id" | "created_at">;
type VetInput = Omit<VetContact, "id" | "owner_id" | "created_at">;

export async function saveVaccination(
  input: HealthInput,
  id?: string,
): Promise<void> {
  const owner = ownerId();
  const docId = id || newId();
  const path = `vaccinations/${docId}`;
  const cleanFields = {
    vaccine_category: (input.vaccine_category || "").trim().slice(0, 40),
    name: input.name.trim().slice(0, 160),
    manufacturer: (input.manufacturer || "").trim().slice(0, 120),
    batch_number: (input.batch_number || "").trim().slice(0, 80),
    veterinarian: (input.veterinarian || "").trim().slice(0, 120),
    administered_on: input.administered_on,
    due_on: input.due_on || null,
    clinic: input.clinic.trim().slice(0, 160),
    notes: input.notes.trim().slice(0, 2000),
  };
  try {
    const ref = doc(db, "vaccinations", docId);
    if (id) {
      await updateDoc(ref, {
        ...cleanFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        owner_id: owner,
        pet_id: input.pet_id,
        ...cleanFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      id ? OperationType.UPDATE : OperationType.CREATE,
      path,
    );
  }
}

export async function saveVet(input: VetInput, id?: string): Promise<void> {
  const owner = ownerId();
  const docId = id || newId();
  const path = `vet_contacts/${docId}`;
  const cleanFields = {
    name: input.name.trim().slice(0, 160),
    clinic: (input.clinic || "").trim().slice(0, 160),
    phone: input.phone.trim().slice(0, 32),
    address: (input.address || "").trim().slice(0, 300),
    notes: (input.notes || "").trim().slice(0, 2000),
  };
  try {
    const ref = doc(db, "vet_contacts", docId);
    if (id) {
      await updateDoc(ref, {
        ...cleanFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        owner_id: owner,
        pet_id: input.pet_id,
        ...cleanFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      id ? OperationType.UPDATE : OperationType.CREATE,
      path,
    );
  }
}

type TreatmentInput = Omit<Treatment, "id" | "owner_id" | "created_at">;

export async function saveTreatment(
  input: TreatmentInput,
  id?: string,
): Promise<void> {
  const owner = ownerId();
  const docId = id || newId();
  const path = `treatments/${docId}`;
  const cleanName = input.name.trim().slice(0, 160);
  if (!cleanName) throw new Error("USER:მიუთითე პრეპარატის ან პროცედურის სახელი.");
  const freq =
    input.frequency_days !== null &&
    input.frequency_days !== undefined &&
    Number.isFinite(input.frequency_days)
      ? Math.max(0, Math.min(3650, Math.round(input.frequency_days)))
      : null;

  const cleanFields = {
    kind: (input.kind === "medication" ? "medication" : "parasite") as TreatmentKind,
    category: (input.category || "").trim().slice(0, 60),
    name: cleanName,
    dosage: (input.dosage || "").trim().slice(0, 120),
    frequency_days: freq,
    administered_on: input.administered_on,
    next_due_on: input.next_due_on || null,
    notes: (input.notes || "").trim().slice(0, 2000),
  };
  try {
    const ref = doc(db, "treatments", docId);
    if (id) {
      await updateDoc(ref, {
        ...cleanFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        owner_id: owner,
        pet_id: input.pet_id,
        ...cleanFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      id ? OperationType.UPDATE : OperationType.CREATE,
      path,
    );
  }
}

export async function deleteRecord(
  table: "vaccinations" | "treatments" | "vet_contacts" | "memories",
  id: string,
): Promise<void> {
  ownerId();
  const path = `${table}/${id}`;
  try {
    await deleteDoc(doc(db, table, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function makeTagThumbnail(photoPath: string): Promise<string | null> {
  try {
    const src = await signedPhoto(photoPath);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Thumbnail failed"));
      el.src = src;
    });
    const maxDim = 280;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    for (const q of [0.76, 0.6, 0.45]) {
      const out = canvas.toDataURL("image/jpeg", q);
      if (out.length <= 165_000) return out;
    }
    return null;
  } catch {
    return null;
  }
}

export async function savePetTag(
  pet: Pet,
  input: {
    owner_name: string;
    emergency_phone: string;
    alt_phone?: string | null;
    city?: string;
    medical_note?: string;
    reward_note?: string;
    active: boolean;
    lost_mode: boolean;
  },
  existing?: PetTag | null,
): Promise<PetTag> {
  const owner = ownerId();
  const docId = existing?.id || newId();
  const path = `pet_tags/${docId}`;

  const ownerName = input.owner_name.trim().slice(0, 100);
  const emergencyPhone = input.emergency_phone.trim().slice(0, 32);
  if (!ownerName) throw new Error("USER:მიუთითე პატრონის სახელი.");
  if (emergencyPhone.length < 7) {
    throw new Error("USER:მიუთითე სწორი საკონტაქტო ტელეფონის ნომერი.");
  }

  const thumbnail =
    (await makeTagThumbnail(pet.photo_path)) ?? existing?.photo_data_url ?? null;

  const cleanFields = {
    pet_name: pet.name.trim().slice(0, 60),
    species: pet.species,
    breed: pet.breed.trim().slice(0, 100),
    age_text: ageLabel(pet.birth_date).slice(0, 60),
    microchip: pet.microchip?.trim().slice(0, 100) || null,
    owner_name: ownerName,
    emergency_phone: emergencyPhone,
    alt_phone: input.alt_phone?.trim().slice(0, 32) || null,
    city: (input.city || "").trim().slice(0, 120),
    medical_note: (input.medical_note || "").trim().slice(0, 600),
    reward_note: (input.reward_note || "").trim().slice(0, 300),
    photo_data_url: thumbnail,
    active: input.active,
    lost_mode: input.lost_mode,
  };

  try {
    const ref = doc(db, "pet_tags", docId);
    if (existing) {
      await updateDoc(ref, {
        ...cleanFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        owner_id: owner,
        pet_id: pet.id,
        ...cleanFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const nowIso = new Date().toISOString();
    const savedTag: PetTag = {
      id: docId,
      owner_id: owner,
      pet_id: pet.id,
      ...cleanFields,
      created_at: existing?.created_at || nowIso,
      updated_at: nowIso,
    };
    await syncSosAlertForTag(savedTag);
    return savedTag;
  } catch (error) {
    handleFirestoreError(
      error,
      existing ? OperationType.UPDATE : OperationType.CREATE,
      path,
    );
  }
}

export async function syncSosAlertForTag(tag: PetTag): Promise<void> {
  const alertRef = doc(db, "sos_alerts", tag.id);
  const path = `sos_alerts/${tag.id}`;
  if (!tag.active || !tag.lost_mode) {
    try {
      await deleteDoc(alertRef);
    } catch {
      // Ignore when alert document does not exist
    }
    return;
  }
  try {
    let existingSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
    try {
      existingSnap = await getDoc(alertRef);
    } catch (err) {
      const code =
        typeof err === "object" && err && "code" in err
          ? String((err as { code?: unknown }).code)
          : "";
      if (code !== "permission-denied" && code !== "not-found") {
        throw err;
      }
    }
    const prev =
      existingSnap && existingSnap.exists()
        ? (existingSnap.data() as Record<string, unknown>)
        : null;
    const lostSince =
      prev && prev.active === true && typeof prev.lost_since === "string"
        ? prev.lost_since
        : new Date().toISOString();
    const payload = {
      pet_name: tag.pet_name,
      species: tag.species,
      breed: tag.breed,
      age_text: tag.age_text,
      owner_name: tag.owner_name,
      contact_phone: tag.emergency_phone,
      city: tag.city,
      medical_note: tag.medical_note,
      reward_note: tag.reward_note,
      photo_data_url: tag.photo_data_url,
      active: true,
      lost_since: lostSince,
    };
    if (existingSnap && existingSnap.exists()) {
      await updateDoc(alertRef, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(alertRef, {
        owner_id: tag.owner_id,
        pet_id: tag.pet_id,
        tag_id: tag.id,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCommunitySosAlerts(
  onAlerts: (alerts: SosAlert[]) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  const path = "sos_alerts";
  const q = query(
    collection(db, path),
    where("active", "==", true),
    limit(25),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const alerts: SosAlert[] = snapshot.docs
        .map((item) => {
          const raw = item.data();
          return {
            id: item.id,
            owner_id: String(raw.owner_id || ""),
            pet_id: String(raw.pet_id || ""),
            tag_id: String(raw.tag_id || item.id),
            pet_name: String(raw.pet_name || ""),
            species: (raw.species === "cat" ? "cat" : "dog") as Pet["species"],
            breed: String(raw.breed || ""),
            age_text: String(raw.age_text || ""),
            owner_name: String(raw.owner_name || ""),
            contact_phone: String(raw.contact_phone || ""),
            city: String(raw.city || ""),
            medical_note: String(raw.medical_note || ""),
            reward_note: String(raw.reward_note || ""),
            photo_data_url: raw.photo_data_url
              ? String(raw.photo_data_url)
              : null,
            active: Boolean(raw.active),
            lost_since: String(raw.lost_since || toIso(raw.updatedAt)),
            created_at: toIso(raw.createdAt),
            updated_at: toIso(raw.updatedAt),
          };
        })
        .sort((a, b) => b.lost_since.localeCompare(a.lost_since));
      onAlerts(alerts);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    },
  );
}

export async function deletePetTag(tagId: string): Promise<void> {
  ownerId();
  const path = `pet_tags/${tagId}`;
  try {
    await deleteDoc(doc(db, "sos_alerts", tagId)).catch(() => undefined);
    await deleteDoc(doc(db, "pet_tags", tagId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getPetTagPublic(tagId: string): Promise<PetTag | null> {
  const cleanId = tagId.trim();
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(cleanId)) return null;
  try {
    const snap = await withTransientRetry(() =>
      getDoc(doc(db, "pet_tags", cleanId)),
    );
    if (!snap.exists()) return null;
    const tag = mapPetTag(snap.id, snap.data());
    if (!tag.active && auth.currentUser?.uid !== tag.owner_id) {
      return null;
    }
    return tag;
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? String((error as { code?: unknown }).code)
        : "";
    if (code === "permission-denied" || code === "not-found") {
      return null;
    }
    throw error;
  }
}

export async function saveMemory(
  input: { pet_id: string; caption: string; taken_on: string },
  file: File | null,
  previous?: Memory,
): Promise<void> {
  const owner = ownerId();
  const photoPath = file
    ? await uploadPhoto(file, "memories")
    : previous?.photo_path;
  if (!photoPath) throw new Error("USER:ჯერ აირჩიე ფოტო.");
  const docId = previous?.id || newId();
  const path = `memories/${docId}`;
  const cleanCaption = input.caption.trim().slice(0, 300);
  try {
    const ref = doc(db, "memories", docId);
    if (previous) {
      await updateDoc(ref, {
        caption: cleanCaption,
        photo_path: photoPath,
        taken_on: input.taken_on,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        owner_id: owner,
        pet_id: input.pet_id,
        caption: cleanCaption,
        photo_path: photoPath,
        taken_on: input.taken_on,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (file && previous?.photo_path && previous.photo_path !== photoPath) {
      await removePhoto(previous.photo_path).catch(() => undefined);
    }
  } catch (error) {
    if (file) await removePhoto(photoPath).catch(() => undefined);
    handleFirestoreError(
      error,
      previous ? OperationType.UPDATE : OperationType.CREATE,
      path,
    );
  }
}

export async function getBooths(pet: Pet): Promise<Booth[]> {
  ownerId();
  const path = "partner_booths";
  try {
    const snap = await getDocs(
      query(collection(db, path), where("is_active", "==", true), limit(50)),
    );
    const booths: Booth[] = snap.docs.map((item) => {
      const raw = item.data();
      return {
        id: item.id,
        name: String(raw.name),
        category: raw.category as Booth["category"],
        title: String(raw.title),
        description: String(raw.description),
        image_url: raw.image_url ? String(raw.image_url) : null,
        website: raw.website ? String(raw.website) : null,
        address: String(raw.address || ""),
        offer_label: String(raw.offer_label || ""),
        species: Array.isArray(raw.species) ? (raw.species as Booth["species"]) : [],
        breeds: Array.isArray(raw.breeds) ? (raw.breeds as string[]) : [],
        min_age_months: Number(raw.min_age_months || 0),
        max_age_months:
          raw.max_age_months !== null && raw.max_age_months !== undefined
            ? Number(raw.max_age_months)
            : null,
        starts_at: String(raw.starts_at),
        expires_at: raw.expires_at ? String(raw.expires_at) : null,
        is_active: Boolean(raw.is_active),
        voucher_limit:
          raw.voucher_limit !== null && raw.voucher_limit !== undefined
            ? Number(raw.voucher_limit)
            : null,
      };
    });
    const age = ageMonths(pet.birth_date);
    const now = Date.now();
    return booths.filter(
      (booth) =>
        (!booth.species.length || booth.species.includes(pet.species)) &&
        (!booth.breeds.length ||
          booth.breeds.some(
            (breed) =>
              breed.toLocaleLowerCase("ka-GE") ===
              pet.breed.toLocaleLowerCase("ka-GE"),
          )) &&
        age >= booth.min_age_months &&
        (booth.max_age_months === null || age <= booth.max_age_months) &&
        Date.parse(booth.starts_at) <= now &&
        (!booth.expires_at || Date.parse(booth.expires_at) > now),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function claimVoucher(
  boothId: string,
  petId: string,
): Promise<Voucher> {
  const owner = ownerId();
  const voucherId = `${owner}_${boothId}`;
  const path = `user_vouchers/${voucherId}`;
  try {
    let existingSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
    try {
      existingSnap = await getDoc(doc(db, "user_vouchers", voucherId));
    } catch (err) {
      const code =
        typeof err === "object" && err && "code" in err
          ? String((err as { code?: unknown }).code)
          : "";
      if (code !== "permission-denied" && code !== "not-found") {
        throw err;
      }
    }
    if (existingSnap && existingSnap.exists()) {
      const raw = existingSnap.data() as Record<string, unknown>;
      return {
        id: existingSnap.id,
        owner_id: String(raw.owner_id),
        pet_id: String(raw.pet_id),
        booth_id: String(raw.booth_id),
        code: String(raw.code),
        status: raw.status as Voucher["status"],
        expires_at: raw.expires_at ? String(raw.expires_at) : null,
        created_at: toIso(raw.createdAt),
      };
    }
    const boothSnap = await getDoc(doc(db, "partner_booths", boothId));
    if (!boothSnap.exists() || !boothSnap.data().is_active) {
      throw new Error("USER:შეთავაზება ამოიწურა ან აღარ არის ხელმისაწვდომი.");
    }
    const code = newId().replace(/-/g, "");
    const expiresAt = boothSnap.data().expires_at
      ? String(boothSnap.data().expires_at)
      : null;
    await setDoc(doc(db, "user_vouchers", voucherId), {
      owner_id: owner,
      pet_id: petId,
      booth_id: boothId,
      code,
      status: "active",
      expires_at: expiresAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id: voucherId,
      owner_id: owner,
      pet_id: petId,
      booth_id: boothId,
      code,
      status: "active",
      expires_at: expiresAt,
      created_at: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("USER:")) throw error;
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function cancelVoucher(id: string): Promise<void> {
  ownerId();
  const path = `user_vouchers/${id}`;
  try {
    await updateDoc(doc(db, "user_vouchers", id), {
      status: "cancelled",
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function applyForBooth(input: {
  business_name: string;
  contact_name: string;
  email: string;
  phone: string;
  category: "clinic" | "shop";
  message: string;
}): Promise<void> {
  const owner = ownerId();
  const id = newId();
  const path = `partner_applications/${id}`;
  const cleanPayload = {
    business_name: input.business_name.trim().slice(0, 160),
    contact_name: input.contact_name.trim().slice(0, 160),
    email: input.email.trim().slice(0, 254),
    phone: input.phone.trim().slice(0, 32),
    category: input.category,
    message: input.message.trim().slice(0, 3000),
  };
  try {
    await setDoc(doc(db, "partner_applications", id), {
      owner_id: owner,
      ...cleanPayload,
      status: "pending",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function startWalk(petId: string): Promise<WalkSession> {
  const owner = ownerId();
  const id = newId();
  const startedAt = new Date().toISOString();
  const path = `walk_sessions/${id}`;
  const defaultMood: Mood = "friendly";
  try {
    await setDoc(doc(db, "walk_sessions", id), {
      owner_id: owner,
      pet_id: petId,
      mood: defaultMood,
      started_at: startedAt,
      ended_at: null,
      route: [],
      distance_m: 0,
      paw_coins: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      id,
      owner_id: owner,
      pet_id: petId,
      mood: defaultMood,
      started_at: startedAt,
      ended_at: null,
      route: [],
      distance_m: 0,
      paw_coins: 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWalk(
  id: string,
  route: RoutePoint[],
  finish = false,
): Promise<WalkSession> {
  ownerId();
  const path = `walk_sessions/${id}`;
  const cleanRoute = route.map((point) => ({
    lat: point.lat,
    lng: point.lng,
    timestamp: point.timestamp,
    accuracy: point.accuracy,
    ...(point.segment_start ? { segment_start: true } : {}),
  }));
  const distance_m = Math.trunc(routeDistance(cleanRoute) * 100) / 100;
  const paw_coins = finish ? Math.floor(distance_m / 10) : 0;
  const ended_at = finish ? new Date().toISOString() : null;
  try {
    const ref = doc(db, "walk_sessions", id);
    await updateDoc(ref, {
      route: cleanRoute,
      distance_m,
      paw_coins,
      ...(finish ? { ended_at } : {}),
      updatedAt: serverTimestamp(),
    });
    const snap = await getDoc(ref);
    const raw = snap.data() || {};
    return {
      id,
      owner_id: String(raw.owner_id || ""),
      pet_id: String(raw.pet_id || ""),
      mood: (raw.mood as Mood) || "friendly",
      started_at: String(raw.started_at || new Date().toISOString()),
      ended_at,
      route: cleanRoute,
      distance_m,
      paw_coins,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWalk(id: string): Promise<void> {
  ownerId();
  const path = `walk_sessions/${id}`;
  try {
    await deleteDoc(doc(db, "walk_sessions", id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
