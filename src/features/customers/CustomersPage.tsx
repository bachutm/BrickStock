import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import { useConfirm } from "../../components/ConfirmDialog";
import { FilterToolbar } from "../../components/FilterToolbar";
import { PageBar } from "../../components/PageBar";
import { StatusOk } from "../../components/StatusOk";
import { useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import {
  createCustomer,
  deleteCustomer,
  listCustomerSales,
  listCustomers,
  setCustomerBanned,
  setSaleCustomerRating,
  updateCustomer,
} from "../../lib/customersApi";
import { notifyDataChanged, useDataReload } from "../../lib/dataEvents";
import { formatDate } from "../../lib/date";
import { useMoney } from "../../lib/CurrencyProvider";
import { pageSlice, useFitPage } from "../../lib/useFitPage";
import { AddressFields } from "../../components/AddressFields";
import { CountryFlag } from "../../components/CountryFlag";
import { formatPostalAddress } from "../../lib/address";
import { countryName } from "../../lib/country";
import type { CustomerDraft, CustomerView, SaleSummary } from "../../types/sale";

function uniqueOptions(values: Array<string | null | undefined>): { value: string; label: string }[] {
  const set = [...new Set(values.map((value) => (value ?? "").trim()).filter(Boolean))];
  set.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return set.map((value) => ({ value, label: value }));
}

function emptyDraft(): CustomerDraft {
  return {
    name: "",
    nick: null,
    company: null,
    phone: null,
    email: null,
    address: null,
    street: null,
    postalCode: null,
    city: null,
    country: null,
    shippingNote: null,
    nip: null,
    notes: null,
  };
}

function draftFrom(row: CustomerView): CustomerDraft {
  return {
    name: row.name,
    nick: row.nick,
    company: row.company,
    phone: row.phone,
    email: row.email,
    address: row.address,
    street: row.street,
    postalCode: row.postalCode,
    city: row.city,
    country: row.country,
    shippingNote: row.shippingNote,
    nip: row.nip,
    notes: row.notes,
  };
}

export function CustomersPage({ active = true }: { active?: boolean }) {
  const { t } = useI18n();
  const { format } = useMoney();
  const { confirm, dialog } = useConfirm();
  const [rows, setRows] = useState<CustomerView[]>([]);
  const customerSort = useClientSort<CustomerView>();
  const [query, setQuery] = useState("");
  const [banFilter, setBanFilter] = useState("");
  const [nickFilter, setNickFilter] = useState("");
  const [phoneFilter, setPhoneFilter] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [countryFilter, setCountryFilter] = useState("");
  const [nipFilter, setNipFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(0);
  const { ref: tableRef, pageSize } = useFitPage();
  const [editing, setEditing] = useState<CustomerView | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => {
    if (!active) setFormOpen(false);
  }, [active]);
  const [draft, setDraft] = useState<CustomerDraft>(emptyDraft());
  const [preview, setPreview] = useState<CustomerView | null>(null);
  const [sales, setSales] = useState<SaleSummary[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listCustomers());
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (banFilter === "banned" && !row.banned) return false;
      if (banFilter === "ok" && row.banned) return false;
      if (nickFilter && (row.nick ?? "") !== nickFilter) return false;
      if (phoneFilter && (row.phone ?? "") !== phoneFilter) return false;
      if (companyFilter && (row.company ?? "") !== companyFilter) return false;
      if (countryFilter && (row.country ?? "") !== countryFilter) return false;
      if (nipFilter && (row.nip ?? "") !== nipFilter) return false;
      if (!q) return true;
      const hay = [
        row.name,
        row.nick ?? "",
        row.company ?? "",
        row.phone ?? "",
        row.email ?? "",
        row.city ?? "",
        row.country ?? "",
        row.nip ?? "",
        row.notes ?? "",
        row.shippingNote ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rows, query, banFilter, nickFilter, phoneFilter, companyFilter, countryFilter, nipFilter]);

  const paged = pageSlice(
    customerSort.apply(filtered, (row, key) =>
      key === "name"
        ? row.name
        : key === "phone"
          ? row.phone ?? ""
          : key === "country"
            ? row.country ?? ""
            : key === "company"
              ? row.company ?? ""
              : key === "nip"
                ? row.nip ?? ""
                : key === "status"
                  ? row.banned
                    ? 1
                    : 0
                  : row.nick ?? "",
    ),
    page,
    pageSize,
  );

  useEffect(() => {
    setPage(0);
  }, [query, banFilter, nickFilter, phoneFilter, companyFilter, countryFilter, nipFilter]);

  useEffect(() => {
    if (page !== paged.page) setPage(paged.page);
  }, [page, paged.page]);

  async function openPreview(row: CustomerView) {
    try {
      setPreview(row);
      setSales(await listCustomerSales(row.id));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setDraft(emptyDraft());
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const saved = editing
        ? await updateCustomer(editing.id, draft)
        : await createCustomer(draft);
      if (!editing) notifyDataChanged();
      setMessage(
        editing
          ? t("customers.saved", { name: saved.name })
          : t("customers.created", { name: saved.name }),
      );
      closeForm();
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onBan(row: CustomerView) {
    setSaving(true);
    try {
      const saved = await setCustomerBanned(row.id, !row.banned);
      setMessage(
        saved.banned
          ? t("customers.banned", { name: saved.name })
          : t("customers.unbanned", { name: saved.name }),
      );
      if (preview?.id === saved.id) setPreview(saved);
      setError(null);
      notifyDataChanged();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onDelete(row: CustomerView) {
    const ok = await confirm({
      title: t("customers.deleteTitle"),
      message: t("customers.deleteMsg", { name: row.name }),
      confirmLabel: t("common.delete"),
      danger: true,
    });
    if (!ok) return;
    setSaving(true);
    try {
      await deleteCustomer(row.id);
      if (preview?.id === row.id) setPreview(null);
      if (editing?.id === row.id) closeForm();
      setMessage(t("customers.deleted", { name: row.name }));
      setError(null);
      notifyDataChanged();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onRate(saleId: number, rating: number | null) {
    try {
      await setSaleCustomerRating(saleId, rating);
      if (preview) setSales(await listCustomerSales(preview.id));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const countryOptions = useMemo(() => {
    const codes = [...new Set(rows.map((row) => row.country).filter((code): code is string => Boolean(code)))];
    codes.sort((a, b) => countryName(a).localeCompare(countryName(b)));
    return codes;
  }, [rows]);

  const filters = useMemo(
    () => [
      {
        id: "nick",
        pinned: true,
        label: t("field.nick"),
        value: nickFilter,
        onChange: setNickFilter,
        options: [
          { value: "", label: t("common.all") },
          ...uniqueOptions(rows.map((row) => row.nick)),
        ],
      },
      {
        id: "ban",
        pinned: true,
        label: t("field.status"),
        value: banFilter,
        onChange: setBanFilter,
        options: [
          { value: "", label: t("common.all") },
          { value: "ok", label: t("customers.active") },
          { value: "banned", label: t("customers.bannedList") },
        ],
      },
      {
        id: "phone",
        label: t("field.phone"),
        value: phoneFilter,
        onChange: setPhoneFilter,
        options: [
          { value: "", label: t("common.all") },
          ...uniqueOptions(rows.map((row) => row.phone)),
        ],
      },
      {
        id: "country",
        label: t("field.country"),
        value: countryFilter,
        onChange: setCountryFilter,
        options: [
          { value: "", label: t("common.all") },
          ...countryOptions.map((code) => ({
            value: code,
            label: countryName(code),
          })),
        ],
      },
      {
        id: "company",
        label: t("field.company"),
        value: companyFilter,
        onChange: setCompanyFilter,
        options: [
          { value: "", label: t("common.all") },
          ...uniqueOptions(rows.map((row) => row.company)),
        ],
      },
      {
        id: "nip",
        label: t("field.nip"),
        value: nipFilter,
        onChange: setNipFilter,
        options: [
          { value: "", label: t("common.all") },
          ...uniqueOptions(rows.map((row) => row.nip)),
        ],
      },
    ],
    [t, rows, nickFilter, banFilter, phoneFilter, countryFilter, companyFilter, nipFilter, countryOptions],
  );

  const saleCount = sales.length;
  const saleTotal = sales.reduce((sum, row) => sum + row.salePriceGrosze, 0);

  return (
    <div className="flex h-full min-h-0 flex-col gap-5">
      {dialog}
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[16rem] flex-1">
          <FilterToolbar
            query={query}
            onQueryChange={setQuery}
            searchPlaceholder={t("filter.searchPlaceholder")}
            filters={filters}
          />
        </div>
        <button
          type="button"
          className="app-btn app-btn-primary"
          onClick={() => {
            setEditing(null);
            setDraft(emptyDraft());
            setFormOpen(true);
          }}
        >
          {t("customers.add")}
        </button>
      </div>

      <div ref={tableRef} className="app-table-wrap app-table-fit">
        <table className="app-table">
          <thead>
            <tr>
              {(
                [
                  ["nick", t("field.nick")],
                  ["name", t("field.customerName")],
                  ["phone", t("field.phone")],
                  ["country", t("field.country")],
                  ["company", t("field.company")],
                  ["nip", t("field.nip")],
                  ["status", t("field.status")],
                ] as const
              ).map(([key, label]) => (
                <SortTh
                  key={key}
                  label={label}
                  hint={t("field.sortHint")}
                  active={customerSort.spec?.key === key}
                  onClick={() => customerSort.toggle(key)}
                />
              ))}
              <th>{t("field.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="app-muted">
                  {t("common.loading")}
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="app-muted">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              paged.rows.map((row) => (
                <tr
                  key={row.id}
                  className="cursor-pointer hover:bg-[var(--surface-2)]"
                  onClick={() => void openPreview(row)}
                >
                  <td className="font-medium">{row.nick ?? "—"}</td>
                  <td>{row.name}</td>
                  <td>{row.phone ?? "—"}</td>
                  <td>
                    <span className="inline-flex items-center gap-2">
                      <CountryFlag code={row.country} />
                      {row.country ? countryName(row.country) : "—"}
                    </span>
                  </td>
                  <td>{row.company ?? "—"}</td>
                  <td>{row.nip ?? "—"}</td>
                  <td>{row.banned ? t("customers.bannedList") : t("customers.active")}</td>
                  <td onClick={(event) => event.stopPropagation()}>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        className="text-[var(--accent)] hover:underline"
                        onClick={() => {
                          setEditing(row);
                          setDraft(draftFrom(row));
                          setFormOpen(true);
                        }}
                      >
                        {t("common.edit")}
                      </button>
                      <button
                        type="button"
                        className="text-[var(--accent)] hover:underline disabled:opacity-50"
                        disabled={saving}
                        onClick={() => void onBan(row)}
                      >
                        {row.banned ? t("customers.unban") : t("customers.ban")}
                      </button>
                      <button
                        type="button"
                        className="text-[var(--danger)] hover:underline disabled:opacity-50"
                        disabled={saving}
                        onClick={() => void onDelete(row)}
                      >
                        {t("common.delete")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <PageBar page={paged.page} pages={paged.pages} total={filtered.length} onPage={setPage} />

      {formOpen
        ? createPortal(
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeForm();
          }}
        >
          <form
            className="app-card flex max-h-[calc(100dvh-2rem)] w-full max-w-3xl flex-col overflow-hidden"
            onSubmit={(event) => void onSave(event)}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h3 className="shrink-0 px-5 pt-5 text-lg font-semibold tracking-tight">
              {editing ? t("common.edit") : t("customers.addTitle")}
            </h3>
            <div className="mt-3 grid min-h-0 flex-1 gap-3 overflow-y-auto px-5 pb-4 md:grid-cols-2">
              <Field label={`${t("field.customerName")} *`}>
                <input
                  className="app-input"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  required
                />
              </Field>
              <Field label={t("field.nick")}>
                <input
                  className="app-input"
                  value={draft.nick ?? ""}
                  onChange={(e) => setDraft({ ...draft, nick: e.target.value || null })}
                />
              </Field>
              <Field label={t("field.company")}>
                <input
                  className="app-input"
                  value={draft.company ?? ""}
                  onChange={(e) => setDraft({ ...draft, company: e.target.value || null })}
                />
              </Field>
              <Field label={t("field.phone")}>
                <input
                  className="app-input"
                  value={draft.phone ?? ""}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value || null })}
                />
              </Field>
              <Field label={t("field.email")}>
                <input
                  className="app-input"
                  value={draft.email ?? ""}
                  onChange={(e) => setDraft({ ...draft, email: e.target.value || null })}
                />
              </Field>
              <div className="md:col-span-2">
                <AddressFields
                  value={{
                    street: draft.street ?? "",
                    postalCode: draft.postalCode ?? "",
                    city: draft.city ?? "",
                    country: draft.country ?? "",
                  }}
                  onChange={(next) =>
                    setDraft({
                      ...draft,
                      street: next.street || null,
                      postalCode: next.postalCode || null,
                      city: next.city || null,
                      country: next.country || null,
                      address: formatPostalAddress(next) || null,
                    })
                  }
                />
              </div>
              <Field label={t("field.shippingNote")}>
                <textarea
                  className="app-input"
                  rows={2}
                  value={draft.shippingNote ?? ""}
                  onChange={(e) => setDraft({ ...draft, shippingNote: e.target.value || null })}
                />
              </Field>
              <Field label={t("field.nip")}>
                <input
                  className="app-input"
                  value={draft.nip ?? ""}
                  onChange={(e) => setDraft({ ...draft, nip: e.target.value || null })}
                />
              </Field>
              <Field label={t("field.notes")}>
                <textarea
                  className="app-input"
                  rows={2}
                  value={draft.notes ?? ""}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value || null })}
                />
              </Field>
            </div>
            <div className="flex shrink-0 gap-2 border-t border-[var(--border)] px-5 py-4">
              <button type="submit" className="app-btn app-btn-primary" disabled={saving}>
                {t("common.save")}
              </button>
              <button
                type="button"
                className="app-btn app-btn-secondary"
                onClick={closeForm}
              >
                {t("common.cancel")}
              </button>
            </div>
          </form>
        </div>,
        document.body,
      ) : null}

      {preview ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreview(null);
          }}
        >
          <div
            className="app-card flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
              <div>
                <h3 className="text-lg font-semibold tracking-tight">{preview.name}</h3>
                {preview.nick ? <p className="app-muted text-sm">{preview.nick}</p> : null}
                <p className="app-muted text-sm">
                  {preview.company ? `${preview.company} · ` : ""}
                  <span className="inline-flex items-center gap-1">
                    <CountryFlag code={preview.country} />
                    {formatPostalAddress(preview) || "—"}
                  </span>
                </p>
                <p className="app-muted text-sm">
                  {t("customers.purchases")}: {saleCount} · {t("customers.total")}: {format(saleTotal)}
                  {preview.banned ? ` · ${t("customers.bannedList")}` : ""}
                </p>
                {preview.shippingNote ? (
                  <p className="mt-1 text-sm">
                    {t("field.shippingNote")}: {preview.shippingNote}
                  </p>
                ) : null}
              </div>
              <button type="button" className="app-muted hover:underline" onClick={() => setPreview(null)}>
                {t("common.close")}
              </button>
            </div>
            <div className="overflow-auto p-5">
              {sales.length === 0 ? (
                <p className="app-muted">{t("common.empty")}</p>
              ) : (
                <table className="app-table">
                  <thead>
                    <tr>
                      <th>{t("field.date")}</th>
                      <th>{t("field.sku")}</th>
                      <th>{t("common.price")}</th>
                      <th>{t("customers.rating")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sales.map((sale) => (
                      <tr key={sale.id}>
                        <td>{formatDate(sale.saleDate)}</td>
                        <td>
                          {sale.productSku} · {sale.productName}
                        </td>
                        <td>{format(sale.salePriceGrosze)}</td>
                        <td>
                          <select
                            className="app-input"
                            value={sale.customerRating ?? ""}
                            onChange={(e) =>
                              void onRate(sale.id, e.target.value ? Number(e.target.value) : null)
                            }
                          >
                            <option value="">—</option>
                            <option value="1">1</option>
                            <option value="2">2</option>
                            <option value="3">3</option>
                            <option value="4">4</option>
                            <option value="5">5</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="app-muted">{label}</span>
      {children}
    </label>
  );
}
