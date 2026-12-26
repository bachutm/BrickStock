import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { useConfirm } from "../../components/ConfirmDialog";
import { hideAppSplash } from "../../components/SplashScreen";
import { SetupCornerTools } from "../../components/SidebarFooter";
import { useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import {
  applyTheme,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  type ThemePreference,
} from "../../lib/theme";
import {
  createProfile,
  deleteProfile,
  listProfiles,
  notifyProfileChanged,
  openProfile,
  prepareProfiles,
  profileHintQuestion,
  recoverProfilePassword,
  renameProfile,
  setProfileAvatar,
  setProfileAvatarFile,
  type ProfileSummary,
} from "../../lib/profilesApi";
import { saveDisplayName } from "../../lib/displayName";
import {
  loadAutoDashboard,
  loadLastProfileId,
  takeSkipAutoDashboard,
} from "../../lib/autoDashboardPrefs";
import { AVATAR_PRESETS, AvatarEditButton, ProfileAvatar } from "./ProfileAvatar";

export function ProfileGate({ onOpened }: { onOpened: (profile: ProfileSummary) => void }) {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirm();
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deletePassword, setDeletePassword] = useState("");
  const [recoverId, setRecoverId] = useState<string | null>(null);
  const [recoverQuestion, setRecoverQuestion] = useState<string | null>(null);
  const [recoverAnswer, setRecoverAnswer] = useState("");
  const [recoverPassword, setRecoverPassword] = useState("");
  const [avatarFor, setAvatarFor] = useState<string | null>(null);
  const [themePref, setThemePref] = useState<ThemePreference>(() => loadThemePreference());

  async function openFirstProfile() {
    const created = await createProfile("Domyślny");
    const opened = await openProfile(created.id);
    notifyProfileChanged();
    hideAppSplash();
    onOpened(opened);
  }

  async function reload() {
    const rows = await listProfiles();
    if (rows.length === 0) {
      await openFirstProfile();
      return;
    }
    setProfiles(rows);
  }

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen("app-close-requested", async () => {
          const { getCurrentWindow } = await import("@tauri-apps/api/window");
          await getCurrentWindow().destroy();
        }),
      )
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    applyTheme(resolveTheme(themePref));
    saveThemePreference(themePref);
  }, [themePref]);

  useEffect(() => {
    let alive = true;
    prepareProfiles()
      .then(async (rows) => {
        if (!alive) return;
        if (rows.length === 0) {
          await openFirstProfile();
          return;
        }
        const skip = takeSkipAutoDashboard();
        const lastId = loadLastProfileId();
        const auto = !skip && loadAutoDashboard()
          ? rows.find((row) => row.id === lastId && !row.hasPassword) ??
            (rows.length === 1 && !rows[0].hasPassword ? rows[0] : undefined)
          : undefined;
        if (auto) {
          const opened = await openProfile(auto.id);
          if (!alive) return;
          notifyProfileChanged();
          hideAppSplash();
          onOpened(opened);
          return;
        }
        setProfiles(rows);
        setError(null);
        hideAppSplash();
      })
      .catch((err: unknown) => {
        if (!alive) return;
        void listProfiles()
          .then((rows) => {
            if (!alive) return;
            setProfiles(rows);
          })
          .catch(() => {
            if (!alive) return;
            setProfiles([]);
          });
        setError(errorMessage(err) || t("profiles.loadError"));
        hideAppSplash();
      });
    return () => {
      alive = false;
    };
  }, [onOpened, t]);

  async function open(profile: ProfileSummary) {
    if (profile.hasPassword && passwordFor !== profile.id) {
      setPasswordFor(profile.id);
      setPassword("");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const opened = await openProfile(profile.id, profile.hasPassword ? password : undefined);
      notifyProfileChanged();
      onOpened(opened);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell flex min-h-screen items-center justify-center overflow-auto p-6 text-[var(--text)]">
      {dialog}
      <div className="app-card w-full max-w-lg p-5">
        <h1 className="text-lg font-semibold">{t("profiles.title")}</h1>
        {(profiles?.length ?? 0) > 0 ? (
          <p className="app-muted mt-1 text-sm">{t("profiles.hint")}</p>
        ) : null}
        {error ? <p className="mt-3 text-sm text-[var(--danger)]">{error}</p> : null}
        <ul className="mt-4 flex flex-col gap-2">
          {(profiles ?? []).map((profile) => (
            <li key={profile.id} className="rounded-xl border border-[var(--border)] p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <ProfileAvatar avatar={profile.avatar} name={profile.name} />
                  <button
                    type="button"
                    className="text-left"
                    data-profile-open={profile.id}
                    disabled={busy}
                    onClick={() => {
                      if (profile.hasPassword && passwordFor === profile.id) {
                        setPasswordFor(null);
                        setPassword("");
                        setError(null);
                        return;
                      }
                      void open(profile);
                    }}
                  >
                    <p className="font-medium">{profile.name}</p>
                    <p className="app-muted text-sm">
                      {profile.hasPassword ? t("profiles.hasPassword") : t("profiles.noPassword")}
                    </p>
                  </button>
                  <AvatarEditButton
                    label={t("profiles.avatarChange")}
                    disabled={busy}
                    onClick={() => setAvatarFor(avatarFor === profile.id ? null : profile.id)}
                  />
                </div>
              </div>
              {passwordFor === profile.id ? (
                <div className="mt-2 flex flex-col gap-2">
                  <div className="flex gap-2">
                    <input
                      className="app-input"
                      type="password"
                      autoComplete="off"
                      autoFocus
                      placeholder={t("profiles.password")}
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void open(profile);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="app-btn app-btn-primary px-3"
                      disabled={busy}
                      title={t("profiles.open")}
                      aria-label={t("profiles.open")}
                      onClick={() => void open(profile)}
                    >
                      &gt;
                    </button>
                  </div>
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        setError(null);
                        try {
                          const question = await profileHintQuestion(profile.id);
                          setRecoverId(profile.id);
                          setRecoverQuestion(question);
                          setRecoverAnswer("");
                          setRecoverPassword("");
                        } catch (err) {
                          setError(errorMessage(err));
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    {t("profiles.forgot")}
                  </button>
                </div>
              ) : null}
              {recoverId === profile.id ? (
                recoverQuestion ? (
                  <div className="mt-2 flex flex-col gap-2">
                    <p className="app-muted text-sm">{t("profiles.forgotHint")}</p>
                    <p className="text-sm font-medium">{recoverQuestion}</p>
                    <input
                      className="app-input"
                      autoComplete="off"
                      placeholder={t("setup.hintAnswer")}
                      value={recoverAnswer}
                      onChange={(event) => setRecoverAnswer(event.target.value)}
                    />
                    <input
                      className="app-input"
                      type="password"
                      autoComplete="off"
                      placeholder={t("profiles.newPassword")}
                      value={recoverPassword}
                      onChange={(event) => setRecoverPassword(event.target.value)}
                    />
                    <button
                      type="button"
                      className="app-btn app-btn-secondary"
                      disabled={
                        busy ||
                        recoverAnswer.trim().length < 3 ||
                        recoverPassword.trim().length < 8
                      }
                      onClick={() => {
                        void (async () => {
                          setBusy(true);
                          setError(null);
                          try {
                            await recoverProfilePassword(
                              profile.id,
                              recoverAnswer,
                              recoverPassword,
                            );
                            setRecoverId(null);
                            setPassword(recoverPassword);
                            setError(null);
                          } catch (err) {
                            setError(errorMessage(err));
                          } finally {
                            setBusy(false);
                          }
                        })();
                      }}
                    >
                      {t("profiles.forgotSave")}
                    </button>
                  </div>
                ) : (
                  <p className="app-muted mt-2 text-sm">{t("profiles.noHint")}</p>
                )
              ) : null}
              {avatarFor === profile.id ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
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
                            await setProfileAvatar(profile.id, preset);
                            setAvatarFor(null);
                            await reload();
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
                          await setProfileAvatarFile(profile.id, path);
                          setAvatarFor(null);
                          await reload();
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
                  <p className="app-muted w-full text-xs">{t("profiles.avatarHint")}</p>
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="app-btn app-btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    setRenameId(profile.id);
                    setRenameValue(profile.name);
                  }}
                >
                  {t("profiles.rename")}
                </button>
                <button
                  type="button"
                  className="app-btn app-btn-danger"
                  disabled={busy}
                  onClick={() => {
                    void (async () => {
                      const ok = await confirm({
                        title: t("profiles.deleteTitle"),
                        message: t("profiles.deleteMsg", { name: profile.name }),
                        danger: true,
                      });
                      if (!ok) return;
                      if (profile.hasPassword) {
                        setDeleteId(profile.id);
                        setDeletePassword("");
                        return;
                      }
                      const again = await confirm({
                        title: t("profiles.deleteAgainTitle"),
                        message: t("profiles.deleteAgainMsg", { name: profile.name }),
                        danger: true,
                      });
                      if (!again) return;
                      const wipeBackups = await confirm({
                        title: t("profiles.deleteBackupsTitle"),
                        message: t("profiles.deleteBackupsMsg", { name: profile.name }),
                        confirmLabel: t("settings.resetBackupsYes"),
                        cancelLabel: t("settings.resetBackupsNo"),
                        danger: true,
                      });
                      setBusy(true);
                      try {
                        await deleteProfile(profile.id, undefined, wipeBackups === true);
                        await reload();
                      } catch (err) {
                        setError(errorMessage(err));
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                >
                  {t("profiles.delete")}
                </button>
              </div>
              {deleteId === profile.id ? (
                <div className="mt-2 flex gap-2">
                  <input
                    className="app-input"
                    type="password"
                    autoComplete="off"
                    placeholder={t("profiles.deletePassword")}
                    value={deletePassword}
                    onChange={(event) => setDeletePassword(event.target.value)}
                  />
                  <button
                    type="button"
                    className="app-btn app-btn-danger"
                    disabled={busy || deletePassword.trim().length === 0}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        try {
                          const wipeBackups = await confirm({
                            title: t("profiles.deleteBackupsTitle"),
                            message: t("profiles.deleteBackupsMsg", { name: profile.name }),
                            confirmLabel: t("settings.resetBackupsYes"),
                            cancelLabel: t("settings.resetBackupsNo"),
                            danger: true,
                          });
                          await deleteProfile(profile.id, deletePassword, wipeBackups === true);
                          setDeleteId(null);
                          await reload();
                        } catch (err) {
                          setError(errorMessage(err));
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    {t("profiles.delete")}
                  </button>
                </div>
              ) : null}
              {renameId === profile.id ? (
                <div className="mt-2 flex gap-2">
                  <input
                    className="app-input"
                    value={renameValue}
                    onChange={(event) => setRenameValue(event.target.value)}
                  />
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    disabled={busy}
                    onClick={() => {
                      void (async () => {
                        setBusy(true);
                        try {
                          await renameProfile(profile.id, renameValue);
                          saveDisplayName(renameValue);
                          setRenameId(null);
                          await reload();
                        } catch (err) {
                          setError(errorMessage(err));
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    {t("profiles.rename")}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        {(profiles?.length ?? 0) > 0 ? (
        <div className="mt-4 flex gap-2">
          {creating ? (
            <input
              className="app-input"
              placeholder={t("profiles.name")}
              value={newName}
              autoFocus
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setCreating(false);
                  setNewName("");
                  return;
                }
                if (event.key !== "Enter" || busy || newName.trim().length === 0) return;
                event.preventDefault();
                void (async () => {
                  setBusy(true);
                  try {
                    await createProfile(newName);
                    setNewName("");
                    setCreating(false);
                    await reload();
                  } catch (err) {
                    setError(errorMessage(err));
                  } finally {
                    setBusy(false);
                  }
                })();
              }}
            />
          ) : null}
          <button
            type="button"
            className="app-btn app-btn-secondary"
            disabled={busy || (creating && newName.trim().length === 0)}
            onClick={() => {
              if (!creating) {
                setCreating(true);
                return;
              }
              void (async () => {
                setBusy(true);
                try {
                  await createProfile(newName);
                  setNewName("");
                  setCreating(false);
                  await reload();
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            {t("profiles.create")}
          </button>
        </div>
        ) : null}
      </div>
      <SetupCornerTools themePref={themePref} onThemeChange={setThemePref} />
    </div>
  );
}
