import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../i18n";
import { formatDate } from "../lib/date";
import {
  entriesSince,
  loadChangelog,
  markChangelogSeen,
  type ChangelogEntry,
} from "../lib/changelog";

export function ChangelogDialog({
  onClose,
  since,
}: {
  onClose: () => void;
  since?: string | null;
}) {
  const { t, locale } = useI18n();
  const [entries, setEntries] = useState<ChangelogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [full, setFull] = useState(since == null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void loadChangelog(locale)
      .then((all) => {
        if (!alive) return;
        setEntries(since != null && !full ? entriesSince(all, since) : all);
      })
      .catch(() => {
        if (!alive) return;
        setEntries([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [since, locale, full]);

  const visible = entries;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          markChangelogSeen();
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="app-card flex max-h-[min(36rem,calc(100vh-2rem))] w-full max-w-lg flex-col overflow-hidden"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
          <h2 className="text-lg font-semibold tracking-tight">{t("about.changelog")}</h2>
          <button
            type="button"
            className="app-btn app-btn-secondary"
            onClick={() => {
              markChangelogSeen();
              onClose();
            }}
          >
            {t("common.close")}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4 text-sm">
          {loading ? (
            <p className="app-muted">{t("common.loading")}</p>
          ) : visible.length === 0 ? (
            <p className="app-muted">{t("common.empty")}</p>
          ) : (
            visible.map((entry) => (
              <section key={entry.version} className="mb-5">
                <h3 className="font-semibold">
                  v{entry.version}
                  {entry.date ? ` · ${formatDate(entry.date)}` : ""}
                </h3>
                <pre className="changelog-body mt-2">{entry.body}</pre>
              </section>
            ))
          )}
        </div>
        {since != null && !full ? (
          <div className="border-t border-[var(--border)] px-5 py-3">
            <button
              type="button"
              className="text-[var(--accent)] hover:underline"
              onClick={() => setFull(true)}
            >
              {t("changelog.full")}
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
