import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  onAuthStateChanged,
  sendEmailVerification,
  signOut,
  type User,
} from "firebase/auth";
import {
  getPetData,
  getPets,
  getProfile,
  saveProfile,
  subscribeCommunitySosAlerts,
  syncSosAlertForTag,
} from "./api";
import {
  hasLockPromptCompleted,
  loadLockConfig,
  type AppLockConfig,
} from "./appLock";
import { Auth } from "./AuthViews";
import { entryGate, phoneHref } from "./domain";
import {
  DeleteRecordDialog,
  HealthPage,
  MemoriesPage,
  Overview,
  RecordEditor,
  type DeleteTarget,
  type Editor,
} from "./HealthHub";
import { AppLockSetupDialog, LockScreen } from "./LockScreen";
import { PetWizard } from "./PetWizard";
import { ProfilePage } from "./ProfilePage";
import { PublicTagPage } from "./PublicTagPage";
import { auth, errorMessage, isConfigured } from "./firebase";
import {
  Brand,
  Button,
  Dialog,
  ErrorNotice,
  Photo,
  Skeleton,
} from "./components/UI";
import {
  ensureNotifyWorkerRegistered,
  getBrowserNotificationState,
  loadPushedSosKeys,
  loadSeenSosKeys,
  markSosAlertsPushed,
  markSosAlertsSeen,
  requestBrowserNotifications,
  sendSosSystemNotification,
  sosAlertKey,
  type BrowserNotificationState,
} from "./notifications";
import { LiveSosBanner, NotificationsDialog } from "./SosNotifications";
import {
  ArrowRight,
  Bell,
  Camera,
  Heart,
  HeartPulse,
  LayoutDashboard,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from "./components/icons";
import {
  emptyPetData,
  type Page,
  type Pet,
  type PetData,
  type Profile,
  type SosAlert,
} from "./types";
import { useWalkTracker } from "./useWalkTracker";

const ClubPage = lazy(() =>
  import("./ClubPage").then((module) => ({ default: module.ClubPage })),
);
const WalkPage = lazy(() =>
  import("./WalkPage").then((module) => ({ default: module.WalkPage })),
);
const pages: { id: Page; label: string; short: string; icon: typeof Heart }[] =
  [
    {
      id: "overview",
      label: "ჩემი სივრცე",
      short: "მთავარი",
      icon: LayoutDashboard,
    },
    {
      id: "health",
      label: "ჯანმრთელობა",
      short: "მოვლა",
      icon: HeartPulse,
    },
    { id: "memories", label: "მოგონებები", short: "ალბომი", icon: Camera },
    { id: "club", label: "კლუბი და სტენდები", short: "კლუბი", icon: Heart },
    { id: "walk", label: "სეირნობის რადარი", short: "სეირნობა", icon: MapPin },
    {
      id: "profile",
      label: "მეგობრის პროფილი",
      short: "პროფილი",
      icon: UserRound,
    },
  ];
function currentPage(): Page {
  return (
    pages.find((page) => `#${page.id}` === location.hash)?.id || "overview"
  );
}

function readPublicTagParam(): string {
  const fromQuery = new URLSearchParams(window.location.search).get("tag");
  if (fromQuery) return fromQuery.trim();
  const hashMatch = /^#tag=([^&]+)$/.exec(window.location.hash);
  return hashMatch ? decodeURIComponent(hashMatch[1]).trim() : "";
}

export default function App() {
  const [publicTagId, setPublicTagId] = useState<string>(readPublicTagParam);
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState("");
  const [pets, setPets] = useState<Pet[] | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [dataError, setDataError] = useState("");
  const [retry, setRetry] = useState(0);
  const [verifyTick, setVerifyTick] = useState(0);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyError, setVerifyError] = useState("");
  const [verifyNotice, setVerifyNotice] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const userRef = useRef<User | null>(null);

  useEffect(() => {
    const syncTagFromUrl = () => setPublicTagId(readPublicTagParam());
    window.addEventListener("popstate", syncTagFromUrl);
    window.addEventListener("hashchange", syncTagFromUrl);
    return () => {
      window.removeEventListener("popstate", syncTagFromUrl);
      window.removeEventListener("hashchange", syncTagFromUrl);
    };
  }, []);

  useEffect(() => {
    if (!isConfigured) {
      setAuthLoading(false);
      return;
    }
    const unsubscribe = onAuthStateChanged(
      auth,
      (nextUser) => {
        if (userRef.current?.uid !== nextUser?.uid) {
          setPets(null);
          setProfile(null);
          setVerifyError("");
          setVerifyNotice("");
        }
        userRef.current = nextUser;
        setUser(nextUser);
        setAuthError("");
        setAuthLoading(false);
      },
      (cause) => {
        userRef.current = null;
        setUser(null);
        setPets(null);
        setProfile(null);
        setAuthError(errorMessage(cause));
        setAuthLoading(false);
      },
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const activeUser = auth.currentUser || user;
  const emailVerified = Boolean(activeUser?.emailVerified);

  useEffect(() => {
    if (!activeUser || !emailVerified) return;
    let active = true;
    setDataError("");
    void Promise.all([getPets(), getProfile()])
      .then(async ([friends, account]) => {
        let resolvedProfile = account;
        if (!resolvedProfile && activeUser.displayName?.trim()) {
          await saveProfile(activeUser.displayName.trim()).catch(() => undefined);
          resolvedProfile = await getProfile().catch(() => account);
        }
        if (active) {
          setPets(friends);
          setProfile(resolvedProfile);
        }
      })
      .catch((cause) => {
        if (active) setDataError(errorMessage(cause));
      });
    return () => {
      active = false;
    };
  }, [activeUser?.uid, emailVerified, retry, verifyTick]);

  async function logout() {
    await signOut(auth);
    setPets(null);
    setProfile(null);
    setUser(null);
    setDataError("");
    setVerifyError("");
    setVerifyNotice("");
  }

  async function checkVerification() {
    const current = auth.currentUser;
    if (!current || verifyBusy) return;
    setVerifyBusy(true);
    setVerifyError("");
    setVerifyNotice("");
    try {
      await current.reload();
      if (auth.currentUser?.emailVerified) {
        await auth.currentUser.getIdToken(true);
      }
      setVerifyTick((value) => value + 1);
      if (!auth.currentUser?.emailVerified) {
        setVerifyNotice(
          "ელფოსტა ჯერ არ დადასტურებულა. შეამოწმე ფოსტა (და Spam საქაღალდე), დააჭირე ბმულს და სცადე ხელახლა.",
        );
      }
    } catch (cause) {
      setVerifyError(errorMessage(cause));
    } finally {
      setVerifyBusy(false);
    }
  }

  async function resendVerification() {
    const current = auth.currentUser;
    if (!current || verifyBusy || resendCooldown > 0) return;
    setVerifyBusy(true);
    setVerifyError("");
    setVerifyNotice("");
    try {
      await sendEmailVerification(current);
      setResendCooldown(60);
      setVerifyNotice(
        `ვერიფიკაციის ბმული ხელახლა გაიგზავნა მისამართზე ${current.email || ""}.`,
      );
    } catch (cause) {
      setVerifyError(errorMessage(cause));
    } finally {
      setVerifyBusy(false);
    }
  }

  function exitPublicTag() {
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete("tag");
    if (cleanUrl.hash.startsWith("#tag=")) cleanUrl.hash = "";
    history.replaceState(null, "", cleanUrl.toString());
    setPublicTagId("");
  }

  function openPublicTag(tagId: string) {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("tag", tagId);
    nextUrl.hash = "";
    history.pushState(null, "", nextUrl.toString());
    setPublicTagId(tagId);
  }

  if (publicTagId) {
    return <PublicTagPage tagId={publicTagId} onExitToApp={exitPublicTag} />;
  }

  if (authLoading)
    return (
      <main className="gate-loading">
        <Brand />
        <Skeleton label="პირადი ანგარიშის შემოწმება" />
      </main>
    );
  if (!activeUser) return <Auth initialError={authError} />;
  const gate = entryGate(true, emailVerified, pets?.length || 0);
  if (gate === "verify")
    return (
      <main className="gate-loading">
        <Brand />
        <div className="card gate-error">
          <span className="card-icon warm">
            <Mail size={24} />
          </span>
          <h1>დაადასტურე შენი ელფოსტა</h1>
          <p className="muted">
            დადასტურების ბმული გაგზავნილია მისამართზე{" "}
            <strong>{activeUser.email}</strong>. გახსენი წერილი, დააჭირე
            ვერიფიკაციის ბმულს და შემდეგ დააჭირე შემოწმებას.
          </p>
          {verifyError && <ErrorNotice message={verifyError} />}
          {verifyNotice && (
            <p className="success-notice" role="status">
              {verifyNotice}
            </p>
          )}
          <div className="verify-actions">
            <Button
              type="button"
              variant="primary"
              busy={verifyBusy}
              onClick={() => void checkVerification()}
            >
              <RefreshCw size={16} />
              დავადასტურე — გაგრძელება
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={verifyBusy || resendCooldown > 0}
              onClick={() => void resendVerification()}
            >
              {resendCooldown > 0
                ? `ხელახლა გაგზავნა (${resendCooldown}წმ)`
                : "ბმულის ხელახლა გაგზავნა"}
            </Button>
            <Button
              variant="ghost"
              disabled={verifyBusy}
              onClick={() => {
                void logout().catch((cause) => setAuthError(errorMessage(cause)));
              }}
            >
              ანგარიშიდან გასვლა
            </Button>
          </div>
        </div>
      </main>
    );
  if (dataError || pets === null)
    return (
      <main className="gate-loading">
        <Brand />
        {dataError ? (
          <div className="card gate-error">
            <h1>შენი სივრცე დროებით მიუწვდომელია</h1>
            <ErrorNotice
              message={dataError}
              onRetry={() => setRetry((value) => value + 1)}
            />
            <Button
              variant="ghost"
              onClick={() => {
                void logout().catch((cause) =>
                  setAuthError(errorMessage(cause)),
                );
              }}
            >
              ანგარიშიდან გასვლა
            </Button>
          </div>
        ) : (
          <Skeleton />
        )}
      </main>
    );
  if (gate === "onboarding")
    return (
      <PetWizard
        ownerEmail={activeUser.email}
        onSaved={(pet) => setPets([pet])}
        onLogout={logout}
      />
    );
  return (
    <Workspace
      key={activeUser.uid}
      user={activeUser}
      pets={pets}
      setPets={setPets}
      profile={profile}
      setProfile={setProfile}
      logout={logout}
      onPreviewTag={openPublicTag}
    />
  );
}

function Workspace({
  user,
  pets,
  setPets,
  profile,
  setProfile,
  logout,
  onPreviewTag,
}: {
  user: User;
  pets: Pet[];
  setPets: (pets: Pet[]) => void;
  profile: Profile | null;
  setProfile: (profile: Profile | null) => void;
  logout: () => Promise<void>;
  onPreviewTag: (tagId: string) => void;
}) {
  const [petId, setPetId] = useState(pets[0].id);
  const pet = pets.find((friend) => friend.id === petId) || pets[0];
  const [page, setPage] = useState<Page>(currentPage);
  const [data, setData] = useState<PetData>(emptyPetData);
  const [loadedFor, setLoadedFor] = useState("");
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [addPet, setAddPet] = useState(false);
  const [toast, setToast] = useState("");
  const [lockConfig, setLockConfig] = useState<AppLockConfig | null>(() =>
    loadLockConfig(user.uid),
  );
  const [locked, setLocked] = useState<boolean>(() =>
    Boolean(loadLockConfig(user.uid)?.autoLock),
  );
  const [lockSetupOpen, setLockSetupOpen] = useState<boolean>(
    () => !loadLockConfig(user.uid) && !hasLockPromptCompleted(user.uid),
  );
  const [sosAlerts, setSosAlerts] = useState<SosAlert[]>([]);
  const [sosLoaded, setSosLoaded] = useState(false);
  const [sosError, setSosError] = useState("");
  const [seenSosKeys, setSeenSosKeys] = useState<Set<string>>(() =>
    loadSeenSosKeys(user.uid),
  );
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [dismissedBannerKeys, setDismissedBannerKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [notifPermission, setNotifPermission] =
    useState<BrowserNotificationState>(getBrowserNotificationState);
  const [notifPromptDismissed, setNotifPromptDismissed] = useState<boolean>(
    () => {
      try {
        return (
          localStorage.getItem(`petlog:notif_prompt_dismissed:${user.uid}`) ===
          "1"
        );
      } catch {
        return false;
      }
    },
  );
  const [notifBusy, setNotifBusy] = useState(false);
  const notificationsOpenRef = useRef(false);
  notificationsOpenRef.current = notificationsOpen;
  const initialSosLoadedRef = useRef(false);
  const knownSosKeysRef = useRef<Set<string>>(new Set());
  const syncedLostTagsRef = useRef<Set<string>>(new Set());
  const hiddenAtRef = useRef<number | null>(null);
  const sequence = useRef(0);
  const currentPetRef = useRef(pet.id);
  currentPetRef.current = pet.id;
  const heading = useRef<HTMLElement>(null);

  useEffect(() => {
    if (getBrowserNotificationState() === "granted") {
      void ensureNotifyWorkerRegistered();
    }
    const syncNotifState = () => {
      if (document.visibilityState === "visible") {
        setNotifPermission(getBrowserNotificationState());
      }
    };
    document.addEventListener("visibilitychange", syncNotifState);
    return () => document.removeEventListener("visibilitychange", syncNotifState);
  }, []);

  useEffect(() => {
    if (!user.uid || !user.emailVerified) return;
    initialSosLoadedRef.current = false;
    knownSosKeysRef.current = new Set();
    setSosLoaded(false);
    setSosError("");
    const unsubscribe = subscribeCommunitySosAlerts(
      (alerts) => {
        setSosAlerts(alerts);
        setSosLoaded(true);
        setSosError("");
        if (notificationsOpenRef.current) {
          setSeenSosKeys(markSosAlertsSeen(user.uid, alerts));
        }

        const newlyArrived = alerts.filter(
          (alert) => !knownSosKeysRef.current.has(sosAlertKey(alert)),
        );
        knownSosKeysRef.current = new Set(alerts.map(sosAlertKey));

        if (initialSosLoadedRef.current) {
          const liveOther = newlyArrived.find(
            (alert) => alert.owner_id !== user.uid,
          );
          if (liveOther) {
            setToast(
              `SOS · დაკარგულია ${liveOther.pet_name}! (${liveOther.city || "საქართველო"})`,
            );
          }
        }
        initialSosLoadedRef.current = true;

        if (getBrowserNotificationState() === "granted") {
          const pushed = loadPushedSosKeys(user.uid);
          const freshKeys: string[] = [];
          for (const alert of alerts) {
            const key = sosAlertKey(alert);
            if (!pushed.has(key)) {
              freshKeys.push(key);
              void sendSosSystemNotification(alert);
            }
          }
          if (freshKeys.length > 0) {
            markSosAlertsPushed(user.uid, freshKeys);
          }
        }
      },
      (cause) => {
        setSosLoaded(true);
        setSosError(errorMessage(cause));
      },
    );
    return () => unsubscribe();
  }, [user.uid, user.emailVerified]);

  useEffect(() => {
    const onVisibility = () => {
      if (!lockConfig?.autoLock) return;
      if (document.visibilityState === "hidden") {
        hiddenAtRef.current = Date.now();
      } else if (document.visibilityState === "visible" && hiddenAtRef.current) {
        if (Date.now() - hiddenAtRef.current >= 45_000) {
          setLocked(true);
        }
        hiddenAtRef.current = null;
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [lockConfig?.autoLock]);
  const refresh = useCallback(async () => {
    const id = pet.id;
    const ticket = ++sequence.current;
    try {
      const records = await getPetData(id);
      if (ticket === sequence.current && id === currentPetRef.current) {
        if (records.activeWalk && records.activeWalk.pet_id !== id) {
          setPetId(records.activeWalk.pet_id);
          return;
        }
        setData(records);
        setLoadedFor(id);
        setError("");
      }
    } catch (cause) {
      if (ticket === sequence.current) setError(errorMessage(cause));
    }
  }, [pet.id]);
  useEffect(() => {
    setData(emptyPetData());
    setLoadedFor("");
    setError("");
    void refresh();
    return () => {
      ++sequence.current;
    };
  }, [refresh]);
  useEffect(() => {
    const tag = data.petTag;
    if (
      loadedFor !== pet.id ||
      !tag?.active ||
      !tag.lost_mode ||
      !sosLoaded ||
      sosError ||
      syncedLostTagsRef.current.has(tag.id)
    ) {
      return;
    }
    if (!sosAlerts.some((alert) => alert.tag_id === tag.id)) {
      syncedLostTagsRef.current.add(tag.id);
      void syncSosAlertForTag(tag).catch(() => undefined);
    }
  }, [loadedFor, pet.id, data.petTag, sosLoaded, sosError, sosAlerts]);

  const tracker = useWalkTracker(pet, data.walks, refresh, page === "walk");
  useEffect(() => {
    const listener = () => setPage(currentPage());
    window.addEventListener("hashchange", listener);
    return () => window.removeEventListener("hashchange", listener);
  }, []);
  useEffect(() => {
    document.title = `${pages.find((item) => item.id === page)?.label} — PetLog`;
  }, [page]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);
  function go(value: Page) {
    setPage(value);
    history.pushState(null, "", `#${value}`);
    window.scrollTo({ top: 0, behavior: "instant" });
    requestAnimationFrame(() => heading.current?.focus());
  }
  async function changed() {
    await refresh();
    setToast("შენახულია შენს პირად სივრცეში.");
  }
  const content =
    loadedFor !== pet.id ? (
      error ? (
        <div className="card gate-error">
          <h2>მონაცემები ვერ ჩაიტვირთა</h2>
          <ErrorNotice message={error} onRetry={() => void refresh()} />
        </div>
      ) : (
        <Skeleton />
      )
    ) : (
      <>
        {error && (
          <ErrorNotice message={error} onRetry={() => void refresh()} />
        )}
        <Suspense fallback={<Skeleton />}>
          {page === "overview" && (
            <Overview
              pet={pet}
              data={data}
              displayName={profile?.display_name || ""}
              go={go}
              edit={setEditor}
            />
          )}
          {page === "health" && (
            <HealthPage
              pet={pet}
              data={data}
              edit={setEditor}
              remove={setDeleting}
            />
          )}
          {page === "memories" && (
            <MemoriesPage data={data} edit={setEditor} remove={setDeleting} />
          )}
          {page === "club" && (
            <ClubPage
              key={pet.id}
              pet={pet}
              vouchers={data.vouchers}
              onChanged={changed}
            />
          )}
          {page === "walk" && (
            <WalkPage
              pet={pet}
              walks={data.walks}
              tracker={tracker}
              onChanged={refresh}
            />
          )}
          {page === "profile" && (
            <ProfilePage
              key={pet.id}
              pet={pet}
              data={data}
              user={user}
              profile={profile}
              onProfile={setProfile}
              onPetSaved={async (updated) => {
                setPets(
                  pets.map((item) => (item.id === updated.id ? updated : item)),
                );
                await refresh();
                setToast("პროფილი განახლებულია.");
              }}
              onPetDeleted={() =>
                setPets(pets.filter((item) => item.id !== pet.id))
              }
              onRefresh={refresh}
              onPreviewTag={onPreviewTag}
              logout={logout}
              walkActive={tracker.active}
              lockConfig={lockConfig}
              onLockConfigChange={(next) => {
                setLockConfig(next);
                if (!next) setLocked(false);
              }}
              onLockNow={() => {
                if (lockConfig) setLocked(true);
              }}
            />
          )}
        </Suspense>
      </>
    );
  const primaryVet = data.vets[0];
  const vetCallHref = primaryVet ? phoneHref(primaryVet.phone) : null;
  const unreadSosCount = sosAlerts.filter(
    (alert) => !seenSosKeys.has(sosAlertKey(alert)),
  ).length;
  const bannerAlert =
    sosAlerts.find(
      (alert) =>
        alert.owner_id !== user.uid &&
        !dismissedBannerKeys.has(sosAlertKey(alert)),
    ) ||
    sosAlerts.find(
      (alert) =>
        !seenSosKeys.has(sosAlertKey(alert)) &&
        !dismissedBannerKeys.has(sosAlertKey(alert)),
    ) ||
    null;

  function openNotifications() {
    setNotificationsOpen(true);
    setNotifPermission(getBrowserNotificationState());
    if (sosAlerts.length > 0) {
      setSeenSosKeys(markSosAlertsSeen(user.uid, sosAlerts));
    }
  }

  async function handleEnableNotifications() {
    if (notifBusy) return;
    setNotifBusy(true);
    try {
      const next = await requestBrowserNotifications();
      setNotifPermission(next);
      if (next === "granted") {
        setToast("მოწყობილობის ნოთიფიქეიშენები ჩართულია.");
        const pushed = loadPushedSosKeys(user.uid);
        const freshKeys: string[] = [];
        for (const alert of sosAlerts) {
          const key = sosAlertKey(alert);
          if (!pushed.has(key)) {
            freshKeys.push(key);
            void sendSosSystemNotification(alert);
          }
        }
        if (freshKeys.length > 0) {
          markSosAlertsPushed(user.uid, freshKeys);
        }
      }
    } finally {
      setNotifBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          heading.current?.focus();
          heading.current?.scrollIntoView({ block: "start" });
        }}
      >
        მთავარ შიგთავსზე გადასვლა
      </a>
      <aside className="sidebar">
        <button
          type="button"
          className="brand-button"
          aria-label="PetLog — მთავარი"
          onClick={() => go("overview")}
        >
          <Brand />
        </button>
        <div className="sidebar-divider" />
        <nav aria-label="მთავარი ნავიგაცია">
          {pages.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${page === item.id ? "active" : ""}`}
              aria-current={page === item.id ? "page" : undefined}
              onClick={() => go(item.id)}
            >
              <item.icon size={20} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            type="button"
            className="sidebar-account"
            onClick={() => go("profile")}
          >
            <span className="account-avatar">
              {(profile?.display_name || user.email || "")
                .slice(0, 1)
                .toUpperCase()}
            </span>
            <span>
              <strong>{profile?.display_name || "ჩემი ანგარიში"}</strong>
              <small>{user.email}</small>
            </span>
            <ArrowRight size={15} />
          </button>
          <button
            type="button"
            className="sidebar-logout"
            disabled={tracker.active || tracker.busy}
            title={
              tracker.active ? "ჯერ შეინახე მიმდინარე სეირნობა" : undefined
            }
            onClick={() => {
              void logout().catch((cause) => setToast(errorMessage(cause)));
            }}
          >
            <LogOut size={15} />
            ანგარიშიდან გასვლა
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="mobile-brand">
            <Brand />
          </div>
          <div className="topbar-breadcrumb">
            <span>შენი პირადი სივრცე</span>
            <span>/</span>
            <strong>{pages.find((item) => item.id === page)?.label}</strong>
          </div>
          <div className="topbar-actions">
            <button
              type="button"
              className={`icon-button notif-bell-btn ${
                sosAlerts.length > 0 ? "has-sos" : ""
              }`}
              aria-label={`შეტყობინებები${
                unreadSosCount > 0 ? ` (${unreadSosCount} წაუკითხავი)` : ""
              }`}
              onClick={openNotifications}
            >
              <Bell size={18} />
              {(unreadSosCount > 0 || sosAlerts.length > 0) && (
                <span className="notif-bell-badge">
                  {unreadSosCount > 0 ? unreadSosCount : sosAlerts.length}
                </span>
              )}
            </button>
            {vetCallHref && primaryVet && (
              <a
                className="topbar-vet-call"
                href={vetCallHref}
                title={`დარეკვა ექიმთან: ${primaryVet.name} (${primaryVet.phone})`}
                aria-label={`ერთი დაჭერით დარეკვა ექიმთან: ${primaryVet.name}`}
              >
                <Phone size={15} />
                <span>{primaryVet.name}</span>
              </a>
            )}
            {tracker.active && (
              <button
                type="button"
                className="active-walk-pill"
                onClick={() => go("walk")}
              >
                <span />
                {tracker.tracking ? "ვსეირნობთ" : "სეირნობა შეჩერებულია"}
              </button>
            )}
            <div className="pet-switcher">
              <Photo path={pet.photo_path} alt={pet.name} />
              <select
                aria-label="აირჩიე მეგობარი"
                value={pet.id}
                onChange={(event) => setPetId(event.target.value)}
                disabled={tracker.active || tracker.busy}
              >
                {pets.map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="icon-button add-pet-button"
              disabled={tracker.active || tracker.busy}
              aria-label="ახალი მეგობრის დამატება"
              onClick={() => setAddPet(true)}
            >
              <Plus size={19} />
            </button>
          </div>
        </header>
        <main
          id="main-content"
          className="main-content"
          ref={heading}
          tabIndex={-1}
        >
          {bannerAlert && (
            <LiveSosBanner
              alert={bannerAlert}
              isOwnPet={bannerAlert.owner_id === user.uid}
              showEnableNotif={notifPermission === "default"}
              onEnableNotif={() => void handleEnableNotifications()}
              onOpenTag={onPreviewTag}
              onDismiss={() =>
                setDismissedBannerKeys((prev) => {
                  const next = new Set(prev);
                  next.add(sosAlertKey(bannerAlert));
                  return next;
                })
              }
            />
          )}
          {!bannerAlert &&
            notifPermission === "default" &&
            !notifPromptDismissed && (
              <div
                className="notif-permission-box"
                style={{ marginBottom: 18 }}
              >
                <div className="notif-permission-copy">
                  <Bell size={18} />
                  <div>
                    <strong>ჩართე SOS ნოთიფიქეიშენები</strong>
                    <p>
                      თუ ვინმეს ძაღლი ან კატა დაიკარგება, მაშინვე მიიღებ
                      შეტყობინებას.
                    </p>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <Button
                    type="button"
                    variant="primary"
                    busy={notifBusy}
                    onClick={() => void handleEnableNotifications()}
                  >
                    <Bell size={15} />
                    ჩართვა
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setNotifPromptDismissed(true);
                      try {
                        localStorage.setItem(
                          `petlog:notif_prompt_dismissed:${user.uid}`,
                          "1",
                        );
                      } catch {
                        // ignore storage quota
                      }
                    }}
                  >
                    მოგვიანებით
                  </Button>
                </div>
              </div>
            )}
          {content}
          <footer className="workspace-footer">
            <span>პატარა მეგობარი. მთელი სიყვარული.</span>
            <span>
              <ShieldCheck size={14} />
              შენი პირადი სივრცე · PetLog
            </span>
          </footer>
        </main>
      </div>
      <nav className="mobile-dock" aria-label="მობილური ნავიგაცია">
        {pages.map((item) => (
          <button
            key={item.id}
            type="button"
            className={page === item.id ? "active" : ""}
            aria-current={page === item.id ? "page" : undefined}
            onClick={() => go(item.id)}
          >
            <item.icon size={20} />
            <span>{item.short}</span>
          </button>
        ))}
      </nav>
      {editor && (
        <RecordEditor
          key={`${editor.kind}-${editor.item?.id || "new"}`}
          editor={editor}
          pet={pet}
          primaryVet={primaryVet}
          onClose={() => setEditor(null)}
          onSaved={changed}
        />
      )}
      {deleting && (
        <DeleteRecordDialog
          target={deleting}
          onClose={() => setDeleting(null)}
          onSaved={changed}
        />
      )}
      {addPet && (
        <Dialog title="ახალი მეგობარი" wide onClose={() => setAddPet(false)}>
          <PetWizard
            ownerEmail={user.email}
            onCancel={() => setAddPet(false)}
            onSaved={(friend) => {
              setPets([...pets, friend]);
              setPetId(friend.id);
              setAddPet(false);
              go("overview");
            }}
          />
        </Dialog>
      )}
      {toast && (
        <div className="toast" role="status">
          <ShieldCheck size={17} />
          {toast}
          <button
            type="button"
            className="text-link"
            onClick={() => setToast("")}
          >
            კარგი
          </button>
        </div>
      )}
      {lockSetupOpen && !locked && (
        <AppLockSetupDialog
          uid={user.uid}
          userLabel={profile?.display_name || user.email || pet.name || "PetLog"}
          existingConfig={lockConfig}
          onConfigured={(next, biometricActive) => {
            setLockConfig(next);
            setToast(
              biometricActive
                ? "Face ID და პირადი კოდი ჩართულია."
                : "პირადი კოდი დაყენებულია.",
            );
          }}
          onClose={() => setLockSetupOpen(false)}
        />
      )}
      {notificationsOpen && (
        <NotificationsDialog
          alerts={sosAlerts}
          currentUserId={user.uid}
          seenKeys={seenSosKeys}
          notifPermission={notifPermission}
          notifBusy={notifBusy}
          sosError={sosError}
          onRequestNotif={handleEnableNotifications}
          onOpenTag={onPreviewTag}
          onClose={() => setNotificationsOpen(false)}
        />
      )}
      {locked && lockConfig && (
        <LockScreen
          uid={user.uid}
          config={lockConfig}
          pet={pet}
          onUnlock={() => setLocked(false)}
          onLogout={logout}
        />
      )}
    </div>
  );
}
