import { useCallback, useEffect, useState, type ReactNode } from "react";
import { subscribeAccountProbe, type AccountProbeRow } from "../../lib/accountProbe";
import { StatusOk } from "../../components/StatusOk";
import { useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { PLATFORM_HOME } from "../../lib/profileLinks";
import { openExternalUrl } from "../../lib/skuLinks";
import {
  clearBricklinkAccount,
  clearBrickowlAccount,
  clearKlockoradarAccount,
  clearRebrickableAccount,
  connectedAccountsStatus,
  saveBricklinkAccount,
  saveBrickowlAccount,
  saveKlockoradarAccount,
  saveRebrickableAccount,
  testBricklinkConnection,
  testBrickowlConnection,
  testRebrickableConnection,
  type AccountStatus,
  type ConnectedAccountsStatus,
  type ConnectionTestResult,
} from "../../lib/settingsApi";

type Props = {
  compact?: boolean;
  onChanged?: () => void;
};

export function AccountsConnectSection({ compact, onChanged }: Props) {
  const { t } = useI18n();
  const [accounts, setAccounts] = useState<ConnectedAccountsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [accountOpen, setAccountOpen] = useState<
    "bricklink" | "rebrickable" | "brickowl" | "klockoradar" | null
  >(null);
  const [blForm, setBlForm] = useState({
    consumerKey: "",
    consumerSecret: "",
    token: "",
    tokenSecret: "",
    username: "",
  });
  const [rbForm, setRbForm] = useState({ apiKey: "", username: "", password: "" });
  const [boForm, setBoForm] = useState({ apiKey: "" });
  const [krForm, setKrForm] = useState({ email: "", publicUrl: "" });
  const [pendingReview, setPendingReview] = useState<string | null>(null);
  const [sectionOpen, setSectionOpen] = useState(true);
  const [probe, setProbe] = useState<AccountProbeRow[]>([]);
  const [hiddenProbe, setHiddenProbe] = useState<string[]>([]);

  const load = useCallback(async (notify = false) => {
    try {
      setAccounts(await connectedAccountsStatus());
      setError(null);
      if (notify) onChanged?.();
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [onChanged]);

  useEffect(() => {
    void load(false);
  }, [load]);
  const reloadAccounts = useCallback(() => {
    void load(false);
  }, [load]);
  useDataReload(reloadAccounts);

  useEffect(() => subscribeAccountProbe((value) => setProbe(value?.rows ?? [])), []);

  useEffect(() => {
    const onFocus = () => {
      setSectionOpen(true);
      const failed = probe.find((row) => !row.ok);
      if (failed) setAccountOpen(failed.id);
      window.setTimeout(() => {
        document.getElementById("accounts-connect")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      }, 50);
    };
    window.addEventListener("accounts-focus", onFocus);
    return () => window.removeEventListener("accounts-focus", onFocus);
  }, [probe]);

  const body = (
    <>
      <StatusOk
        className="mb-2 text-sm"
        tone="error"
        text={error}
        onClose={() => setError(null)}
      />
      {probe
        .filter((row) => !row.ok && !hiddenProbe.includes(row.id))
        .map((row) => (
          <StatusOk
            key={row.id}
            className="mb-2 text-sm"
            tone="error"
            text={t("accounts.probeDown", {
              name:
                row.id === "bricklink"
                  ? "BrickLink"
                  : row.id === "brickowl"
                    ? "BrickOwl"
                    : "Rebrickable",
              detail: row.detail,
            })}
            onClose={() => setHiddenProbe((current) => [...current, row.id])}
          />
        ))}
      <StatusOk className="mb-2 text-sm" text={message} onClose={() => setMessage(null)} />
      {pendingReview ? (
        <div className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
          <p className="text-sm">{t("accounts.savedReview")}</p>
          <p className="mt-1 break-all text-sm font-medium">{pendingReview}</p>
          <button
            type="button"
            className="app-btn app-btn-primary mt-3"
            onClick={() => {
              setPendingReview(null);
              setAccountOpen(null);
              setBlForm({
                consumerKey: "",
                consumerSecret: "",
                token: "",
                tokenSecret: "",
                username: "",
              });
              setRbForm({ apiKey: "", username: "", password: "" });
              setBoForm({ apiKey: "" });
              setKrForm({ email: "", publicUrl: "" });
            }}
          >
            {t("accounts.confirmSave")}
          </button>
        </div>
      ) : null}
      <div className={compact ? "account-grid" : "flex flex-col gap-3"}>
        <AccountRow
          title="BrickLink"
          siteUrl={PLATFORM_HOME.bricklink}
          status={accounts?.bricklink}
          open={accountOpen === "bricklink"}
          onToggle={() => setAccountOpen((v) => (v === "bricklink" ? null : "bricklink"))}
          onDisconnect={async () => {
            setBusy(true);
            try {
              await clearBricklinkAccount();
              setMessage(t("settings.blDisconnected"));
              await load(true);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
          onTest={
            accounts?.bricklink.connected
              ? async () => {
                  setBusy(true);
                  try {
                    return await testBricklinkConnection();
                  } finally {
                    setBusy(false);
                  }
                }
              : undefined
          }
          busy={busy}
        >
          <p className="app-muted mb-3 text-sm">{t("accounts.blHint")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ["consumerKey", "Consumer Key"],
                ["consumerSecret", "Consumer Secret"],
                ["token", "Token"],
                ["tokenSecret", "Token Secret"],
                ["username", t("accounts.usernameOptional")],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex flex-col gap-1 text-sm sm:col-span-1">
                <span className="app-muted">{label}</span>
                <input
                  className="app-input"
                  type={key === "username" ? "text" : "password"}
                  autoComplete="off"
                  value={blForm[key]}
                  onChange={(e) => setBlForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            className="app-btn app-btn-primary mt-3"
            onClick={() => {
              void (async () => {
                setBusy(true);
                try {
                  await saveBricklinkAccount(blForm);
                  setPendingReview(
                    `BrickLink · ${blForm.username || "token"} · ${blForm.consumerKey.slice(-4)}`,
                  );
                  setMessage(t("settings.blConnected"));
                  await load(true);
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            {t("settings.saveBl")}
          </button>
        </AccountRow>

        <AccountRow
          title="Rebrickable"
          siteUrl={PLATFORM_HOME.rebrickable}
          status={accounts?.rebrickable}
          open={accountOpen === "rebrickable"}
          onToggle={() => setAccountOpen((v) => (v === "rebrickable" ? null : "rebrickable"))}
          onDisconnect={async () => {
            setBusy(true);
            try {
              await clearRebrickableAccount();
              setMessage(t("settings.rbDisconnected"));
              await load(true);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
          onTest={
            accounts?.rebrickable.connected
              ? async () => {
                  setBusy(true);
                  try {
                    return await testRebrickableConnection();
                  } finally {
                    setBusy(false);
                  }
                }
              : undefined
          }
          busy={busy}
        >
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              <span className="app-muted">{t("accounts.apiKey")}</span>
              <input
                className="app-input"
                type="password"
                autoComplete="off"
                value={rbForm.apiKey}
                onChange={(e) => setRbForm((f) => ({ ...f, apiKey: e.target.value }))}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("accounts.usernameEmail")}</span>
              <input
                className="app-input"
                value={rbForm.username}
                onChange={(e) => setRbForm((f) => ({ ...f, username: e.target.value }))}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="app-muted">{t("field.passwordUserToken")}</span>
              <input
                className="app-input"
                type="password"
                autoComplete="off"
                value={rbForm.password}
                onChange={(e) => setRbForm((f) => ({ ...f, password: e.target.value }))}
              />
            </label>
          </div>
          <button
            type="button"
            disabled={busy}
            className="app-btn app-btn-primary mt-3"
            onClick={() => {
              void (async () => {
                setBusy(true);
                try {
                  await saveRebrickableAccount(rbForm);
                  setPendingReview(`Rebrickable · ${rbForm.username || rbForm.apiKey.slice(-4)}`);
                  setMessage(t("settings.rbConnected"));
                  await load(true);
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            {t("settings.saveRb")}
          </button>
        </AccountRow>

        <AccountRow
          title="BrickOwl"
          siteUrl={PLATFORM_HOME.brickowl}
          status={accounts?.brickowl}
          open={accountOpen === "brickowl"}
          onToggle={() => setAccountOpen((v) => (v === "brickowl" ? null : "brickowl"))}
          onDisconnect={async () => {
            setBusy(true);
            try {
              await clearBrickowlAccount();
              setMessage(t("settings.boDisconnected"));
              await load(true);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
          onTest={
            accounts?.brickowl.connected
              ? async () => {
                  setBusy(true);
                  try {
                    return await testBrickowlConnection();
                  } finally {
                    setBusy(false);
                  }
                }
              : undefined
          }
          busy={busy}
        >
          <p className="app-muted mb-3 text-sm">{t("accounts.boHint")}</p>
          <label className="flex max-w-md flex-col gap-1 text-sm">
            <span className="app-muted">{t("accounts.apiKey")}</span>
            <input
              className="app-input"
              type="password"
              autoComplete="off"
              value={boForm.apiKey}
              onChange={(e) => setBoForm({ apiKey: e.target.value })}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            className="app-btn app-btn-primary mt-3"
            onClick={() => {
              void (async () => {
                setBusy(true);
                try {
                  await saveBrickowlAccount(boForm);
                  setPendingReview(`BrickOwl · ${boForm.apiKey.slice(-4)}`);
                  setMessage(t("settings.boConnected"));
                  await load(true);
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            {t("settings.saveBo")}
          </button>
        </AccountRow>

        <AccountRow
          title="KlockoRadar"
          siteUrl={PLATFORM_HOME.klockoradar}
          connectedLabel={t("accounts.krProfileOnly")}
          status={accounts?.klockoradar}
          open={accountOpen === "klockoradar"}
          onToggle={() =>
            setAccountOpen((v) => {
              const next = v === "klockoradar" ? null : "klockoradar";
              if (next === "klockoradar" && accounts?.klockoradar.connected) {
                setKrForm({
                  email: accounts.klockoradar.username ?? "",
                  publicUrl: accounts.klockoradar.publicUrl ?? "",
                });
              }
              return next;
            })
          }
          onDisconnect={async () => {
            setBusy(true);
            try {
              await clearKlockoradarAccount();
              setMessage(t("settings.krDisconnected"));
              await load(true);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
          busy={busy}
        >
          <label className="flex max-w-md flex-col gap-1 text-sm">
            <span className="app-muted">{t("setup.nick")}</span>
            <input
              className="app-input"
              type="text"
              autoComplete="off"
              value={krForm.email}
              onChange={(e) => setKrForm({ ...krForm, email: e.target.value })}
            />
          </label>
          <label className="mt-2 flex max-w-md flex-col gap-1 text-sm">
            <span className="app-muted">{t("accounts.krPublicUrl")}</span>
            <input
              className="app-input"
              type="url"
              autoComplete="off"
              placeholder="https://klockoradar.pl/…"
              value={krForm.publicUrl}
              onChange={(e) => setKrForm({ ...krForm, publicUrl: e.target.value })}
            />
          </label>
          <button
            type="button"
            disabled={busy}
            className="app-btn app-btn-primary mt-3"
            onClick={() => {
              void (async () => {
                setBusy(true);
                try {
                  await saveKlockoradarAccount(krForm);
                  setPendingReview(
                    `KlockoRadar · ${krForm.email}${krForm.publicUrl ? ` · ${krForm.publicUrl}` : ""}`,
                  );
                  setMessage(t("settings.krSaved"));
                  await load(true);
                } catch (err) {
                  setError(errorMessage(err));
                } finally {
                  setBusy(false);
                }
              })();
            }}
          >
            {t("settings.saveKr")}
          </button>
        </AccountRow>
      </div>
    </>
  );

  if (compact) return <div className="mt-4">{body}</div>;

  return (
    <details
      id="accounts-connect"
      open={sectionOpen}
      onToggle={(event) => setSectionOpen(event.currentTarget.open)}
      className="app-card overflow-hidden"
    >
      <summary className="cursor-pointer px-4 py-3 text-base font-medium">
        {t("settings.accounts")}
      </summary>
      <div className="border-t border-[var(--border)] p-4">{body}</div>
    </details>
  );
}

function AccountRow({
  title,
  siteUrl,
  status,
  open,
  onToggle,
  onDisconnect,
  onTest,
  connectedLabel,
  busy,
  children,
}: {
  title: string;
  siteUrl: string;
  status: AccountStatus | undefined;
  open: boolean;
  onToggle: () => void;
  onDisconnect: () => void | Promise<void>;
  onTest?: () => Promise<ConnectionTestResult>;
  connectedLabel?: string;
  busy: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const connected = status?.connected ?? false;
  const [testResult, setTestResult] = useState<ConnectionTestResult | { fail: string } | null>(
    null,
  );
  const [testing, setTesting] = useState(false);
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
      {testing ? <p className="app-muted mb-2 text-sm">{t("api.busyTest")}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">{title}</p>
          <p className="app-muted text-sm">
            {connected
              ? `${connectedLabel ?? t("settings.connected")}${status?.username ? ` · ${status.username}` : ""}`
              : t("settings.disconnected")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="app-btn app-btn-secondary"
            onClick={() => void openExternalUrl(siteUrl)}
          >
            {t("accounts.openSite")}
          </button>
          {connected && onTest ? (
            <button
              type="button"
              disabled={busy}
              className="app-btn app-btn-secondary"
              onClick={() => {
                void (async () => {
                  setTesting(true);
                  try {
                    setTestResult(await onTest());
                  } catch (err) {
                    setTestResult({ fail: errorMessage(err) });
                  } finally {
                    setTesting(false);
                  }
                })();
              }}
            >
              {t("settings.testConnection")}
            </button>
          ) : null}
          {connected ? (
            <button
              type="button"
              disabled={busy}
              className="app-btn app-btn-danger"
              onClick={() => void onDisconnect()}
            >
              {t("common.disconnect")}
            </button>
          ) : null}
          <button type="button" className="app-btn app-btn-secondary" onClick={onToggle}>
            {open ? t("common.cancel") : connected ? t("common.change") : t("common.connect")}
          </button>
        </div>
      </div>
      <StatusOk
        className="mt-2 text-sm"
        tone={testFailed(testResult) ? "error" : "ok"}
        text={testResultText(testResult, t)}
        onClose={() => setTestResult(null)}
      />
      {open ? (
        <div className="account-form mt-3 border-t border-[var(--border)] pt-3">{children}</div>
      ) : null}
    </div>
  );
}

function testFailed(result: ConnectionTestResult | { fail: string } | null): boolean {
  if (!result) return false;
  return "fail" in result || !result.ok;
}

function testResultText(
  result: ConnectionTestResult | { fail: string } | null,
  t: (key: "settings.apiOk" | "settings.apiFail") => string,
): string | null {
  if (!result) return null;
  if ("fail" in result) return result.fail;
  return `${t(result.ok ? "settings.apiOk" : "settings.apiFail")} · ${result.detail}`;
}
