import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import {
  listProfiles,
  notifyProfileChanged,
  openProfile,
  setProfileAvatar,
  setProfileAvatarFile,
  type ProfileSummary,
} from "../../lib/profilesApi";
import { StatusOk } from "../../components/StatusOk";
import { AccountsConnectSection } from "../settings/AccountsConnectSection";
import { AVATAR_PRESETS, AvatarEditButton, ProfileAvatar } from "./ProfileAvatar";

export function ProfileMenu({
  profile,
  open,
  onOpenChange,
  onSwitchProfile,
  onOpened,
}: {
  profile: ProfileSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSwitchProfile: () => void;
  onOpened: (profile: ProfileSummary) => void;
}) {
  const { t } = useI18n();
  const [rows, setRows] = useState<ProfileSummary[]>([]);
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    void listProfiles()
      .then(setRows)
      .catch((err: unknown) => setError(errorMessage(err)));
  }, [open]);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(null), 4000);
    return () => window.clearTimeout(timer);
  }, [error]);

  async function switchTo(next: ProfileSummary) {
    if (next.id === profile.id) return;
    if (next.hasPassword && passwordFor !== next.id) {
      setPasswordFor(next.id);
      setPassword("");
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const opened = await openProfile(next.id, next.hasPassword ? password : undefined);
      notifyProfileChanged();
      onOpenChange(false);
      onOpened(opened);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="app-icon-btn"
        aria-label={t("profiles.menu")}
        title={profile.name}
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <ProfileAvatar avatar={profile.avatar} name={profile.name} size={22} />
      </button>
      {open
        ? createPortal(
            <div
              className="confirm-root"
              role="presentation"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) onOpenChange(false);
              }}
            >
              <div
                className="confirm-dialog profile-hub flex max-h-[calc(100dvh-2rem)] w-[min(64rem,100%)] flex-col overflow-hidden"
                role="dialog"
                aria-modal="true"
                aria-label={t("profiles.menu")}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="app-muted text-xs">{t("profiles.current")}</p>
                    <div className="mt-2 flex items-center gap-2">
                      <ProfileAvatar avatar={profile.avatar} name={profile.name} size={32} />
                      <p className="font-medium">{profile.name}</p>
                      <AvatarEditButton
                        label={t("profiles.avatarChange")}
                        disabled={busy}
                        onClick={() => setAvatarOpen((open) => !open)}
                      />
                    </div>
                    {avatarOpen ? (
                      <div className="mt-2 flex flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {AVATAR_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              className="rounded-full"
                              disabled={busy}
                              onClick={() => {
                                void (async () => {
                                  setBusy(true);
                                  try {
                                    const saved = await setProfileAvatar(profile.id, preset);
                                    setAvatarOpen(false);
                                    notifyProfileChanged();
                                    onOpened(saved);
                                    setNotice(t("profiles.avatarSaved"));
                                  } catch (err) {
                                    setError(errorMessage(err));
                                  } finally {
                                    setBusy(false);
                                  }
                                })();
                              }}
                            >
                              <ProfileAvatar avatar={preset} name={profile.name} size={40} />
                            </button>
                          ))}
                          <button
                            type="button"
                            className="app-btn app-btn-secondary"
                            disabled={busy}
                            onClick={() => {
                              void (async () => {
                                const path = await openDialog({
                                  multiple: false,
                                  filters: [{ name: "Image", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
                                });
                                if (!path || Array.isArray(path)) return;
                                setBusy(true);
                                try {
                                  const saved = await setProfileAvatarFile(profile.id, path);
                                  setAvatarOpen(false);
                                  notifyProfileChanged();
                                  onOpened(saved);
                                  setNotice(t("profiles.avatarSaved"));
                                } catch (err) {
                                  setError(errorMessage(err));
                                } finally {
                                  setBusy(false);
                                }
                              })();
                            }}
                          >
                            {t("profiles.avatarFile")}
                          </button>
                        </div>
                        <p className="app-muted text-xs">{t("profiles.avatarHint")}</p>
                      </div>
                    ) : null}
                    <StatusOk text={notice} onClose={() => setNotice(null)} />
                  </div>
                  <button type="button" className="app-muted hover:underline" onClick={() => onOpenChange(false)}>
                    {t("common.close")}
                  </button>
                </div>
                <div className="mt-3 flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
                  <div className="flex flex-col gap-1">
                    {rows
                      .filter((row) => row.id !== profile.id)
                      .map((row) => (
                        <div key={row.id} className="flex flex-col gap-1">
                          <button
                            type="button"
                            className="app-btn app-btn-secondary justify-start"
                            disabled={busy}
                            onClick={() => void switchTo(row)}
                          >
                            {row.name}
                          </button>
                          {passwordFor === row.id ? (
                            <input
                              className="app-input"
                              type="password"
                              value={password}
                              autoFocus
                              placeholder={t("profiles.password")}
                              onChange={(event) => setPassword(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key !== "Enter") return;
                                event.preventDefault();
                                void switchTo(row);
                              }}
                            />
                          ) : null}
                        </div>
                      ))}
                  </div>
                  <StatusOk tone="error" text={error} onClose={() => setError(null)} />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className="app-btn app-btn-secondary profile-hub-back"
                      onClick={() => {
                        onOpenChange(false);
                        onSwitchProfile();
                      }}
                    >
                      {t("profiles.backToPicker")}
                    </button>
                  </div>
                  <AccountsConnectSection compact onChanged={() => undefined} />
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
