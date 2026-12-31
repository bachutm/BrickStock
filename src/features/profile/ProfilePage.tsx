import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import {
  PLATFORM_HOME,
  userProfileUrl,
  type ProfilePlatform,
} from "../../lib/profileLinks";
import { connectedAccountsStatus, type AccountStatus } from "../../lib/settingsApi";
import { openExternalUrl } from "../../lib/skuLinks";
import { InfoHover } from "../../components/InfoHover";
import { StatusOk } from "../../components/StatusOk";
import { useI18n } from "../../i18n";

const PLATFORMS: { id: ProfilePlatform; title: string }[] = [
  { id: "bricklink", title: "BrickLink" },
  { id: "rebrickable", title: "Rebrickable" },
  { id: "brickowl", title: "BrickOwl" },
  { id: "klockoradar", title: "KlockoRadar" },
];

type Props = {
  onOpenSettings: () => void;
};

export function ProfilePage({ onOpenSettings }: Props) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Record<ProfilePlatform, AccountStatus> | null>(
    null,
  );

  const load = useCallback(() => {
    connectedAccountsStatus()
      .then((data) => {
        setAccounts(data);
        setError(null);
      })
      .catch((err: unknown) => {
        setAccounts(null);
        setError(errorMessage(err));
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  useDataReload(load);

  async function openUrl(url: string, key: string) {
    setBusy(key);
    setError(null);
    try {
      await openExternalUrl(url);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <InfoHover text={t("profile.intro")} />
      </div>
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <div className="grid gap-3">
        {PLATFORMS.map((platform) => {
          const status = accounts?.[platform.id];
          const connected = status?.connected ?? false;
          const username = status?.username ?? null;
          const profileUrl =
            status?.publicUrl?.trim() || userProfileUrl(platform.id, username);
          return (
            <section key={platform.id} className="app-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-medium">{platform.title}</h3>
                  <p className="app-muted mt-1 text-sm">
                    {connected
                      ? `${t("settings.connected")}${username ? ` · ${username}` : ""}`
                      : t("settings.disconnected")}
                  </p>
                  {!profileUrl && connected && platform.id === "klockoradar" ? (
                    <p className="app-muted mt-1 text-sm">{t("profile.noPublicUser")}</p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    disabled={busy != null}
                    onClick={() => void openUrl(PLATFORM_HOME[platform.id], `${platform.id}-site`)}
                  >
                    {t("profile.openSite")}
                  </button>
                  <button
                    type="button"
                    className="app-btn app-btn-primary"
                    disabled={busy != null || profileUrl == null}
                    title={profileUrl ? undefined : t("profile.noUser")}
                    onClick={() => {
                      if (profileUrl) void openUrl(profileUrl, `${platform.id}-user`);
                    }}
                  >
                    {t("profile.openUser")}
                  </button>
                  {connected ? (
                    <button
                      type="button"
                      className="app-btn app-btn-secondary px-2"
                      aria-label={t("nav.settings")}
                      title={t("nav.settings")}
                      onClick={onOpenSettings}
                    >
                      <IconGear />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="app-btn app-btn-secondary"
                      onClick={onOpenSettings}
                    >
                      {t("profile.goSettings")}
                    </button>
                  )}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function IconGear() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      aria-hidden
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M4.9 6.5l1.6 1.6M17.5 17.9l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.9 17.5l1.6-1.6M17.5 6.1l1.6-1.6" />
      <path d="M12 8.2a3.8 3.8 0 1 1 0 7.6 3.8 3.8 0 0 1 0-7.6Z" />
    </svg>
  );
}
