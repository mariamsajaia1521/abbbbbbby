import { formatDate } from "./dates";
import { phoneHref } from "./domain";
import {
  AlertTriangle,
  Bell,
  ExternalLink,
  HeartPulse,
  MapPin,
  Phone,
  ShieldCheck,
  X,
} from "./components/icons";
import { Button, Dialog, ErrorNotice } from "./components/UI";
import {
  sosAlertKey,
  type BrowserNotificationState,
} from "./notifications";
import type { SosAlert } from "./types";

function formatAlertDate(iso: string): string {
  const datePart = iso.slice(0, 10);
  const timeMatch = /T(\d{2}:\d{2})/.exec(iso);
  const dateText = /^\d{4}-\d{2}-\d{2}$/.test(datePart)
    ? formatDate(datePart, true)
    : "";
  return timeMatch ? `${dateText} · ${timeMatch[1]}` : dateText;
}

export function LiveSosBanner({
  alert,
  isOwnPet,
  showEnableNotif = false,
  onEnableNotif,
  onOpenTag,
  onDismiss,
}: {
  alert: SosAlert;
  isOwnPet: boolean;
  showEnableNotif?: boolean;
  onEnableNotif?: () => void;
  onOpenTag: (tagId: string) => void;
  onDismiss: () => void;
}) {
  const telHref = phoneHref(alert.contact_phone);

  return (
    <div className="community-sos-banner" role="alert">
      <div className="community-sos-left">
        <div className="community-sos-avatar">
          {alert.photo_data_url ? (
            <img src={alert.photo_data_url} alt={alert.pet_name} />
          ) : (
            <AlertTriangle size={20} />
          )}
        </div>
        <div className="community-sos-copy">
          <div className="community-sos-kicker">
            <AlertTriangle size={14} />
            <span>
              {isOwnPet
                ? "SOS გააქტიურებულია · გაეგზავნა ყველა მომხმარებელს"
                : "SOS · დაკარგულია ცხოველი!"}
            </span>
          </div>
          <strong>
            {alert.pet_name} · {alert.breed} (
            {alert.species === "dog" ? "ძაღლი" : "კატა"})
          </strong>
          <small>
            {[
              alert.city || "საქართველო",
              `პატრონი: ${alert.owner_name}`,
              alert.contact_phone,
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
      </div>
      <div className="community-sos-actions">
        {showEnableNotif && onEnableNotif && (
          <Button
            type="button"
            variant="secondary"
            onClick={onEnableNotif}
          >
            <Bell size={15} />
            შეტყობინებების ჩართვა
          </Button>
        )}
        {telHref && !isOwnPet && (
          <a href={telHref} className="btn btn-primary community-sos-call">
            <Phone size={15} />
            დარეკვა
          </a>
        )}
        <Button
          type="button"
          variant="secondary"
          onClick={() => onOpenTag(alert.tag_id)}
        >
          <ExternalLink size={15} />
          ბარათი
        </Button>
        <button
          type="button"
          className="community-sos-close"
          aria-label="შეტყობინების ჩახურვა"
          onClick={onDismiss}
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}

export function NotificationsDialog({
  alerts,
  currentUserId,
  seenKeys,
  notifPermission,
  notifBusy,
  sosError = "",
  onRequestNotif,
  onOpenTag,
  onClose,
}: {
  alerts: SosAlert[];
  currentUserId: string;
  seenKeys: Set<string>;
  notifPermission: BrowserNotificationState;
  notifBusy: boolean;
  sosError?: string;
  onRequestNotif: () => Promise<void>;
  onOpenTag: (tagId: string) => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="შეტყობინებები და SOS სიგნალები" wide onClose={onClose}>
      <div className="notifications-stack">
        {sosError && <ErrorNotice message={sosError} />}
        <div className="notif-permission-box">
          <div className="notif-permission-copy">
            <Bell size={18} />
            <div>
              <strong>მოწყობილობის ნოთიფიქეიშენები</strong>
              <p>
                {notifPermission === "granted"
                  ? "ჩართულია — დაკარგული ცხოველის SOS სიგნალი შეტყობინებადაც მოგივა."
                  : notifPermission === "denied"
                    ? "ბრაუზერში დაბლოკილია. შეგიძლია ჩართო საიტის პარამეტრებიდან, თუმცა აპში ზარზე ყოველთვის გამოჩნდება."
                    : notifPermission === "unsupported"
                      ? "iPhone-ზე სისტემური ნოთიფიქეიშენებისთვის დაამატე საიტი მთავარ ეკრანზე (Share → Add to Home Screen)."
                      : "ჩართე შეტყობინებები, რომ სხვისი დაკარგული ცხოველის SOS სიგნალი მაშინვე მიიღო."}
              </p>
            </div>
          </div>
          {notifPermission === "default" && (
            <Button
              type="button"
              variant="primary"
              busy={notifBusy}
              onClick={() => void onRequestNotif()}
            >
              <Bell size={15} />
              ჩართვა
            </Button>
          )}
          {notifPermission === "granted" && (
            <span className="badge sage">
              <ShieldCheck size={13} />
              ჩართულია
            </span>
          )}
        </div>

        {alerts.length === 0 ? (
          <div className="notif-empty-state">
            <span className="card-icon warm">
              <ShieldCheck size={22} />
            </span>
            <h3>ამჟამად დაკარგული ცხოველის სიგნალი არ არის</h3>
            <p className="muted">
              როგორც კი რომელიმე მფლობელი ჩართავს SOS რეჟიმს თავის ცხოველზე,
              ყველა მომხმარებელს მყისიერად მოუვა შეტყობინება აქ და ეკრანზე.
            </p>
          </div>
        ) : (
          <div className="notif-alerts-list">
            {alerts.map((alert) => {
              const isNew = !seenKeys.has(sosAlertKey(alert));
              const isOwn = alert.owner_id === currentUserId;
              const telHref = phoneHref(alert.contact_phone);
              return (
                <article
                  key={alert.id}
                  className={`notif-alert-card ${isNew ? "is-new" : ""}`}
                >
                  <div className="notif-alert-top">
                    <div className="notif-alert-avatar">
                      {alert.photo_data_url ? (
                        <img src={alert.photo_data_url} alt={alert.pet_name} />
                      ) : (
                        <span>
                          {alert.pet_name.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div className="notif-alert-main">
                      <div className="notif-alert-badges">
                        <span className="badge rose">
                          <AlertTriangle size={12} />
                          SOS · დაკარგულია!
                        </span>
                        {isOwn && (
                          <span className="badge neutral">შენი მეგობარი</span>
                        )}
                        {isNew && <span className="badge amber">ახალი</span>}
                      </div>
                      <h3>{alert.pet_name}</h3>
                      <p className="notif-alert-breed">
                        {alert.breed} ·{" "}
                        {alert.species === "dog" ? "ძაღლი" : "კატა"}
                        {alert.age_text ? ` · ${alert.age_text}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="notif-alert-meta">
                    <span>პატრონი: {alert.owner_name}</span>
                    {alert.city && (
                      <span className="inline-meta">
                        <MapPin size={13} />
                        {alert.city}
                      </span>
                    )}
                    <span>დრო: {formatAlertDate(alert.lost_since)}</span>
                  </div>

                  {alert.medical_note && (
                    <p className="notif-alert-note medical">
                      <HeartPulse size={14} />
                      <span>{alert.medical_note}</span>
                    </p>
                  )}

                  {alert.reward_note && (
                    <p className="notif-alert-note reward">
                      {alert.reward_note}
                    </p>
                  )}

                  <div className="notif-alert-actions">
                    {telHref && (
                      <a href={telHref} className="btn btn-primary">
                        <Phone size={15} />
                        დარეკვა ({alert.contact_phone})
                      </a>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        onClose();
                        onOpenTag(alert.tag_id);
                      }}
                    >
                      <ExternalLink size={15} />
                      QR ბარათის ნახვა
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </Dialog>
  );
}
