import { useEffect, useState } from "react";
import { getPetTagPublic } from "./api";
import { phoneHref } from "./domain";
import { errorMessage } from "./firebase";
import {
  AlertTriangle,
  ArrowRight,
  HeartPulse,
  MapPin,
  Phone,
  ShieldCheck,
} from "./components/icons";
import { Brand, Button, ErrorNotice, Skeleton } from "./components/UI";
import type { PetTag } from "./types";

export function PublicTagPage({
  tagId,
  onExitToApp,
}: {
  tagId: string;
  onExitToApp: () => void;
}) {
  const [tag, setTag] = useState<PetTag | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const load = () => {
      setLoading(true);
      setError("");
      void getPetTagPublic(tagId)
        .then((result) => {
          if (active) setTag(result);
        })
        .catch((cause) => {
          if (active) setError(errorMessage(cause));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    load();
    return () => {
      active = false;
    };
  }, [tagId]);

  useEffect(() => {
    if (tag) {
      document.title = tag.lost_mode
        ? `SOS · დაკარგულია ${tag.pet_name} — PetLog`
        : `${tag.pet_name} · დამცავი QR საყელო — PetLog`;
    } else {
      document.title = "დამცავი QR საყელო — PetLog";
    }
  }, [tag]);

  const mainPhoneHref = tag ? phoneHref(tag.emergency_phone) : null;
  const altPhoneHref = tag?.alt_phone ? phoneHref(tag.alt_phone) : null;

  return (
    <main className="public-tag-shell">
      <header className="public-tag-topbar">
        <Brand />
        <button
          type="button"
          className="text-link"
          onClick={onExitToApp}
        >
          PetLog აპლიკაცია
          <ArrowRight size={15} />
        </button>
      </header>

      <div className="public-tag-wrap">
        {loading ? (
          <section className="card public-tag-card">
            <Skeleton label="საყელოს ინფორმაცია იტვირთება" />
          </section>
        ) : error ? (
          <section className="card public-tag-card">
            <h1>ინფორმაცია დროებით მიუწვდომელია</h1>
            <ErrorNotice message={error} />
            <Button variant="secondary" onClick={onExitToApp}>
              PetLog-ზე გადასვლა
              <ArrowRight size={16} />
            </Button>
          </section>
        ) : !tag ? (
          <section className="card public-tag-card public-tag-empty">
            <span className="card-icon warm">
              <ShieldCheck size={24} />
            </span>
            <h1>QR ბარათი ვერ მოიძებნა</h1>
            <p className="muted">
              ეს დამცავი QR ბარათი გამორთულია პატრონის მიერ ან ბმული არასწორია.
            </p>
            <Button variant="primary" onClick={onExitToApp}>
              PetLog-ზე გადასვლა
              <ArrowRight size={16} />
            </Button>
          </section>
        ) : (
          <article className="card public-tag-card">
            {tag.lost_mode ? (
              <div className="lost-alert-banner" role="alert">
                <AlertTriangle size={22} />
                <div>
                  <strong>SOS · ცხოველი დაკარგულია!</strong>
                  <p>
                    გთხოვთ, დაუყოვნებლივ დაურეკოთ პატრონს ქვემოთ მოცემულ ნომერზე.
                  </p>
                </div>
              </div>
            ) : (
              <div className="safe-tag-banner">
                <ShieldCheck size={18} />
                <span>PetLog · დამოწმებული დამცავი QR საყელო</span>
              </div>
            )}

            <div className="public-tag-hero">
              <div className="public-tag-avatar">
                {tag.photo_data_url ? (
                  <img src={tag.photo_data_url} alt={tag.pet_name} />
                ) : (
                  <span>{tag.pet_name.slice(0, 1).toUpperCase()}</span>
                )}
              </div>
              <div>
                <span className="eyebrow">თუ მიპოვე, დამეხმარე სახლში დაბრუნებაში</span>
                <h1>{tag.pet_name}</h1>
                <p className="public-tag-meta">
                  {tag.breed} · {tag.species === "dog" ? "ძაღლი" : "კატა"}
                  {tag.age_text ? ` · ${tag.age_text}` : ""}
                </p>
              </div>
            </div>

            <div className="public-tag-cta">
              {mainPhoneHref && (
                <a href={mainPhoneHref} className="btn btn-primary public-call-btn">
                  <Phone size={19} />
                  დარეკვა პატრონთან ({tag.emergency_phone})
                </a>
              )}
              {altPhoneHref && tag.alt_phone && (
                <a href={altPhoneHref} className="btn btn-secondary public-call-btn">
                  <Phone size={17} />
                  სათადარიგო ნომერი ({tag.alt_phone})
                </a>
              )}
            </div>

            <dl className="detail-list public-tag-details">
              <div>
                <dt>პატრონი</dt>
                <dd>{tag.owner_name}</dd>
              </div>
              {tag.city && (
                <div>
                  <dt>ქალაქი / უბანი</dt>
                  <dd className="inline-meta">
                    <MapPin size={14} />
                    {tag.city}
                  </dd>
                </div>
              )}
              {tag.microchip && (
                <div>
                  <dt>მიკროჩიპი / ტეგი</dt>
                  <dd>{tag.microchip}</dd>
                </div>
              )}
            </dl>

            {tag.medical_note && (
              <div className="public-note-box medical">
                <strong>
                  <HeartPulse size={16} />
                  მნიშვნელოვანი სამედიცინო შენიშვნა / ალერგია
                </strong>
                <p>{tag.medical_note}</p>
              </div>
            )}

            {tag.reward_note && (
              <div className="public-note-box reward">
                <strong>დამატებითი შეტყობინება პატრონისგან</strong>
                <p>{tag.reward_note}</p>
              </div>
            )}

            <p className="privacy-line">
              <ShieldCheck size={16} />
              სამედიცინო ისტორია და მფლობელის პირადი ანგარიში დაცულია და
              საჯაროდ არ ჩანს.
            </p>
          </article>
        )}
      </div>
    </main>
  );
}
