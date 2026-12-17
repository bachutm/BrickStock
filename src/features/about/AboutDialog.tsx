import { useState } from "react";
import { createPortal } from "react-dom";
import {
  APP_RELEASE_DATE,
  APP_VERSION,
  CONTACT_EMAIL,
  DONATE_URL,
  GITHUB_URL,
} from "../../lib/appMeta";
import { ChangelogDialog } from "../../components/ChangelogDialog";
import { formatDate } from "../../lib/date";
import { openExternalUrl } from "../../lib/skuLinks";
import { useI18n } from "../../i18n";

type Props = {
  onClose: () => void;
};

export function AboutDialog({ onClose }: Props) {
  const { t } = useI18n();
  const [changelogOpen, setChangelogOpen] = useState(false);

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        className="app-card w-full max-w-md overflow-hidden"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <div>
            <h2 id="about-title" className="text-lg font-semibold tracking-tight">
              {t("about.title")}
            </h2>
            <p className="app-muted mt-1 text-sm">
              {t("about.version", {
                version: APP_VERSION,
                date: formatDate(APP_RELEASE_DATE),
              })}
            </p>
          </div>
          <button type="button" className="app-btn app-btn-secondary" onClick={onClose}>
            {t("common.cancel")}
          </button>
        </div>
        <div className="space-y-4 px-5 py-4 text-sm">
          <section>
            <p className="app-muted">{t("about.body")}</p>
            <p className="app-muted mt-2">{t("about.contactBody")}</p>
            <p className="app-muted mt-2">{t("app.legal")}</p>
          </section>
          <section>
            <h3 className="font-medium">{t("about.contact")}</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {CONTACT_EMAIL ? (
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  onClick={() => void openExternalUrl(`mailto:${CONTACT_EMAIL}`)}
                >
                  {CONTACT_EMAIL}
                </button>
              ) : null}
              <button
                type="button"
                className="app-btn app-btn-secondary"
                onClick={() => void openExternalUrl(GITHUB_URL)}
              >
                {t("about.github")}
              </button>
            </div>
          </section>
          <section>
            <h3 className="font-medium">{t("about.donate")}</h3>
            <p className="app-muted mt-1">{t("about.donateBody")}</p>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                className="app-btn app-btn-primary"
                onClick={() => void openExternalUrl(DONATE_URL)}
              >
                {t("about.donateBtn")}
              </button>
              <button
                type="button"
                className="app-btn app-btn-secondary"
                title={t("about.changelog")}
                aria-label={t("about.changelog")}
                onClick={() => setChangelogOpen(true)}
              >
                <ChangelogIcon />
              </button>
            </div>
            <p className="app-muted mt-3 text-xs">{t("about.aiDisclaimer")}</p>
          </section>
        </div>
      </div>
      {changelogOpen ? <ChangelogDialog onClose={() => setChangelogOpen(false)} /> : null}
    </div>,
    document.body,
  );
}

function ChangelogIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3 6h.01M3 12h.01M3 18h.01" />
    </svg>
  );
}
