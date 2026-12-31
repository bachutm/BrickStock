import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import { useConfirm } from "../../components/ConfirmDialog";
import { type MessageKey, useI18n } from "../../i18n";
import { conditionDisplay } from "../../lib/condition";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { getInventoryItem, listInventory } from "../../lib/inventoryApi";
import { InfoHover } from "../../components/InfoHover";
import { PinnedSelect } from "../../components/PinnedSelect";
import { StatusOk } from "../../components/StatusOk";
import { ItemDetailModal } from "../stock/ItemDetailModal";
import { itemDetailSlot } from "../../lib/modalSlot";
import { useMoney } from "../../lib/CurrencyProvider";
import { groupMoves } from "../../lib/moveGroups";
import { locationLabel } from "../../lib/locationLabel";
import { matchMoveQuery, suggestMoveItems, type MoveCandidate } from "../../lib/moveMatch";
import { listStockMovements } from "../../lib/reportsApi";
import { type StockMovementRow } from "../../types/reports";
import {
  createLocation,
  deleteLocation,
  listLocations,
  moveItemLocation,
  updateLocation,
} from "../../lib/locationsApi";
import {
  createCustomProductType,
  deleteCustomProductType,
  listCustomProductTypes,
  type CustomProductType,
} from "../../lib/productTypes";
import type { InventoryItem } from "../../types/inventory";
import type { Location } from "../../types/location";

type MoveRow = { id: string; query: string; pickedId: number | null };

let moveRowSeq = 0;

function blankMoveRow(): MoveRow {
  moveRowSeq += 1;
  return { id: `move-${moveRowSeq}`, query: "", pickedId: null };
}

function blankMoveRows(): MoveRow[] {
  return [blankMoveRow()];
}

export function LocationsPage({ active = true }: { active?: boolean }) {
  const { t } = useI18n();
  const { format } = useMoney();
  const { confirm, dialog } = useConfirm();
  const [locations, setLocations] = useState<Location[]>([]);
  const locationSort = useClientSort<Location>();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState("");
  const [notes, setNotes] = useState("");
  const [promo, setPromo] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [warehouseOpen, setWarehouseOpen] = useState(false);
  useEffect(() => {
    if (!active) setWarehouseOpen(false);
  }, [active]);
  const [customTypes, setCustomTypes] = useState<CustomProductType[]>([]);
  const [customTypeName, setCustomTypeName] = useState("");
  const [customTypePick, setCustomTypePick] = useState("");
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveRows, setMoveRows] = useState<MoveRow[]>(() => blankMoveRows());
  const [moveSourceId, setMoveSourceId] = useState("");
  const [moveTargetId, setMoveTargetId] = useState("");
  const [moveLog, setMoveLog] = useState<StockMovementRow[]>([]);
  const [logQuery, setLogQuery] = useState("");
  const [mmFilter, setMmFilter] = useState<"all" | "plus" | "minus">("all");
  const [logOpen, setLogOpen] = useState(false);
  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const closeSelected = useRef(() => setSelected(null));
  closeSelected.current = () => setSelected(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [locationRows, inStock, movements, typeRows] = await Promise.all([
        listLocations(),
        listInventory({ status: "IN_STOCK" }),
        listStockMovements(100),
        listCustomProductTypes().catch(() => [] as CustomProductType[]),
      ]);
      setLocations(locationRows);
      setCustomTypes(typeRows);
      setCustomTypePick((prev) =>
        typeRows.some((row) => String(row.id) === prev)
          ? prev
          : String(typeRows[0]?.id ?? ""),
      );
      setItems(
        [...inStock].sort((a, b) => a.instanceNumber.localeCompare(b.instanceNumber)),
      );
      setMoveLog(
        movements.filter(
          (row) =>
            row.movementType === "LOCATION_CHANGE" && (row.note ?? "").includes("→"),
        ),
      );
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return () => itemDetailSlot.release(closeSelected.current);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useDataReload(load);

  function resetForm() {
    setCode("");
    setName("");
    setParentId("");
    setNotes("");
    setPromo(false);
    setEditingId(null);
  }

  function startEdit(location: Location) {
    setWarehouseOpen(true);
    setEditingId(location.id);
    setCode(location.code);
    setName(location.name);
    setParentId(location.parentId ? String(location.parentId) : "");
    setNotes(location.notes ?? "");
    setPromo(location.kind === "PROMO");
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const input = {
        code: code.trim(),
        name: name.trim(),
        parentId: parentId ? Number(parentId) : null,
        notes: notes.trim() || null,
        kind: promo ? ("PROMO" as const) : ("STOCK" as const),
      };
      if (editingId === null) {
        await createLocation(input);
      } else {
        await updateLocation(editingId, input);
      }
      resetForm();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onAddCustomType(event: FormEvent) {
    event.preventDefault();
    const name = customTypeName.trim();
    if (!name) return;
    setSaving(true);
    try {
      const row = await createCustomProductType(name);
      setCustomTypeName("");
      setCustomTypes((prev) =>
        [...prev, row].sort((a, b) => a.name.localeCompare(b.name)),
      );
      setCustomTypePick(String(row.id));
      setMessage(t("type.customSaved", { name: row.name }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onDeleteCustomType(row: CustomProductType) {
    if (row.used > 0) {
      await confirm({
        title: t("type.customTitle"),
        message: t("type.customDeleteUsed", { name: row.name, count: row.used }),
        confirmLabel: t("common.close"),
        hideCancel: true,
      });
      return;
    }
    try {
      await deleteCustomProductType(row.id);
      setCustomTypes((prev) => {
        const next = prev.filter((x) => x.id !== row.id);
        setCustomTypePick(String(next[0]?.id ?? ""));
        return next;
      });
      setMessage(t("type.customDeleted", { name: row.name }));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function onDelete(location: Location) {
    const ok = await confirm({
      title: t("locations.deleteTitle"),
      message: t("confirm.deleteLocationMsg", { name: locationLabel(location) }),
      confirmLabel: t("common.delete"),
      danger: true,
    });
    if (!ok) return;
    try {
      await deleteLocation(location.id);
      if (editingId === location.id) resetForm();
      setMessage(t("msg.locationDeleted", { name: locationLabel(location) }));
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const sourceItems = useMemo(() => {
    if (!moveSourceId) return [];
    return items.filter((item) => String(item.locationId) === moveSourceId);
  }, [items, moveSourceId]);

  function chosenItem(row: MoveRow): MoveCandidate | null {
    const match = matchMoveQuery(row.query, sourceItems);
    if (match.status === "one") return match.item;
    if (match.status === "many") {
      return match.items.find((item) => item.id === row.pickedId) ?? null;
    }
    return null;
  }

  function pickMoveItem(rowId: string, item: MoveCandidate) {
    setMoveRows((current) =>
      current.map((entry) =>
        entry.id === rowId
          ? { ...entry, query: item.instanceNumber, pickedId: item.id }
          : entry,
      ),
    );
  }

  const visibleLog = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    const sides: Array<"plus" | "minus"> =
      mmFilter === "all" ? ["minus", "plus"] : [mmFilter];
    return groupMoves(moveLog).flatMap((rows) =>
      sides
        .map((side) => ({ rows, side }))
        .filter(({ rows: group, side }) => {
          if (!q) return true;
          return group.some((item) => {
            const hay = [
              item.instanceNumber,
              item.productSku,
              item.productName,
              item.fromLocationName ?? "",
              item.toLocationName ?? "",
              item.note ?? "",
              side === "plus" ? "MM+" : "MM-",
            ]
              .join(" ")
              .toLowerCase();
            return hay.includes(q);
          });
        }),
    );
  }, [moveLog, logQuery, mmFilter]);

  async function openLogItem(row: StockMovementRow) {
    try {
      const next = await getInventoryItem(row.inventoryItemId);
      itemDetailSlot.take(closeSelected.current);
      setSelected(next);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function undoMove(rows: StockMovementRow[]) {
    const first = rows[0];
    if (!first) return;
    const ok = await confirm({
      title: t("locations.undoMove"),
      message:
        rows.length > 1
          ? `${t("locations.moveCount", { count: rows.length })}: ${first.toLocationName ?? "—"} → ${first.fromLocationName ?? "—"}`
          : `${first.instanceNumber}: ${first.toLocationName ?? "—"} → ${first.fromLocationName ?? "—"}`,
      confirmLabel: t("locations.undoMove"),
    });
    if (!ok) return;
    setSaving(true);
    try {
      for (const row of rows) {
        await moveItemLocation(row.inventoryItemId, row.fromLocationId ?? null);
      }
      setMessage(t("locations.moveDone", { count: rows.length }));
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const readyMoves = moveRows.flatMap((row) => {
    const item = chosenItem(row);
    if (!item || !moveSourceId || !moveTargetId || moveSourceId === moveTargetId) return [];
    if (String(item.locationId ?? "") !== moveSourceId) return [];
    if (String(item.locationId ?? "") === moveTargetId) return [];
    return [{ itemId: item.id, locationId: Number(moveTargetId) }];
  });

  const moveBlocked =
    moveRows.some((row) => row.query.trim() !== "") &&
    (moveSourceId === "" ||
      moveTargetId === "" ||
      moveSourceId === moveTargetId ||
      moveRows.some((row) => {
        if (!row.query.trim()) return false;
        const item = chosenItem(row);
        if (!item) return true;
        return String(item.locationId ?? "") === moveTargetId;
      }));

  const duplicateMove =
    new Set(readyMoves.map((row) => row.itemId)).size !== readyMoves.length;

  async function onMove(event: FormEvent) {
    event.preventDefault();
    if (readyMoves.length === 0 || moveBlocked || duplicateMove) {
      setError(t("locations.moveNeedRows"));
      return;
    }
    setSaving(true);
    try {
      for (const row of readyMoves) {
        await moveItemLocation(row.itemId, row.locationId);
      }
      setMoveRows(blankMoveRows());
      setMessage(t("locations.moveDone", { count: readyMoves.length }));
      setError(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {dialog}
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="app-table-wrap">
        <table className="app-table">
          <thead>
            <tr>
              {(
                [
                  ["name", t("field.name")],
                  ["parent", t("field.parent")],
                  ["items", t("field.items")],
                  ["notes", t("field.notes")],
                ] as const
              ).map(([key, label]) => (
                <SortTh
                  key={key}
                  label={label}
                  hint={t("field.sortHint")}
                  active={locationSort.spec?.key === key}
                  onClick={() => locationSort.toggle(key)}
                />
              ))}
              <th className="px-3 py-2 font-medium">{t("field.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="app-muted px-3 py-4">
                  {t("common.loading")}
                </td>
              </tr>
            ) : locations.length === 0 ? (
              <tr>
                <td colSpan={5} className="app-muted px-3 py-4">
                  {t("locations.emptyList")}
                </td>
              </tr>
            ) : (
              locationSort
                .apply(locations, (location, key) =>
                  key === "parent"
                    ? location.parentName
                      ? locationLabel({ code: location.parentCode, name: location.parentName })
                      : ""
                    : key === "items"
                      ? location.itemCount
                      : key === "notes"
                        ? location.notes ?? ""
                        : locationLabel(location),
                )
                .map((location) => (
                <tr key={location.id}>
                  <td className="px-3 py-2 font-medium">
                    {locationLabel(location)}
                    {location.kind === "PROMO" ? (
                      <span className="app-muted ml-2 text-xs">{t("locations.promoBadge")}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    {location.parentName
                      ? locationLabel({ code: location.parentCode, name: location.parentName })
                      : "—"}
                  </td>
                  <td className="px-3 py-2">{location.itemCount}</td>
                  <td className="px-3 py-2">{location.notes ?? "—"}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="text-[var(--accent)] hover:underline"
                        onClick={() => startEdit(location)}
                      >
                        {t("common.edit")}
                      </button>
                      <button
                        type="button"
                        className="text-[var(--danger)] hover:underline"
                        onClick={() => void onDelete(location)}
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

      <details
        className="app-card overflow-hidden"
        open={moveOpen}
        onToggle={(event) => setMoveOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer px-4 py-3 text-base font-medium">
          {t("locations.move")}
        </summary>
      <form
        onSubmit={onMove}
        className="border-t border-[var(--border)] p-4"
      >
        <div className="move-wh-row">
          <PinnedSelect
            label={t("field.sourceWarehouse")}
            value={moveSourceId}
            onChange={(next) => {
              setMoveSourceId(next);
              setMoveRows(blankMoveRows());
              if (next && next === moveTargetId) setMoveTargetId("");
            }}
            options={[
              { value: "", label: t("common.select") },
              ...locations.map((location) => ({
                value: String(location.id),
                label:
                  location.kind === "PROMO"
                    ? `${locationLabel(location)} (${t("locations.promoBadge")})`
                    : locationLabel(location),
              })),
            ]}
          />
          <PinnedSelect
            label={t("field.targetWarehouse")}
            value={moveTargetId}
            onChange={setMoveTargetId}
            options={[
              { value: "", label: t("common.select") },
              ...locations.map((location) => ({
                value: String(location.id),
                label:
                  location.kind === "PROMO"
                    ? `${locationLabel(location)} (${t("locations.promoBadge")})`
                    : locationLabel(location),
              })),
            ]}
          />
          <InfoHover text={t("locations.moveHint")} />
        </div>
        <div className="mt-3 overflow-auto">
          <table className="app-table">
            <thead>
              <tr>
                <th className="px-2 py-2 font-medium">{t("locations.colLookup")}</th>
                <th className="px-2 py-2 font-medium">{t("locations.colFound")}</th>
                <th className="px-2 py-2 font-medium">{t("field.warehouse")}</th>
              </tr>
            </thead>
            <tbody>
              {moveRows.map((row) => {
                const suggestions = suggestMoveItems(row.query, sourceItems);
                const chosen = chosenItem(row);
                const samePlace =
                  chosen != null &&
                  moveTargetId !== "" &&
                  String(chosen.locationId ?? "") === moveTargetId;
                const sourceName =
                  locations.find((location) => String(location.id) === moveSourceId)?.name;
                const targetName =
                  locations.find((location) => String(location.id) === moveTargetId)?.name;
                return (
                  <tr key={row.id} className="border-t border-[var(--border)]">
                    <td className="px-2 py-2">
                      <input
                        className={inputClass}
                        value={row.query}
                        onChange={(e) =>
                          setMoveRows((current) =>
                            current.map((entry) =>
                              entry.id === row.id
                                ? { ...entry, query: e.target.value, pickedId: null }
                                : entry,
                            ),
                          )
                        }
                      />
                    </td>
                    <td className="px-2 py-2">
                      {suggestions.items.length === 0 ? (
                        row.query.trim()
                          ? moveSourceId
                            ? t("locations.rowNone")
                            : t("locations.movePickSource")
                          : ""
                      ) : (
                        <div className="flex flex-col items-start gap-1">
                          {suggestions.total > 1 ? (
                            <span className="app-muted text-xs">
                              {t("locations.rowMany", { count: suggestions.total })}
                            </span>
                          ) : null}
                          {suggestions.items.map((item) => (
                            <button
                              key={item.id}
                              type="button"
                              className={`text-left text-sm hover:underline ${
                                chosen?.id === item.id
                                  ? "font-medium text-[var(--text)]"
                                  : "text-[var(--accent)]"
                              }`}
                              onClick={() => pickMoveItem(row.id, item)}
                            >
                              {item.instanceNumber} · {item.productSku} · {item.productName} ·{" "}
                              {conditionLabel(item.conditionLabel, t)}
                              {item.purchasePriceGrosze != null
                                ? ` · ${format(item.purchasePriceGrosze)}`
                                : ""}
                            </button>
                          ))}
                        </div>
                      )}
                      {samePlace ? ` · ${t("locations.alreadyThere")}` : ""}
                    </td>
                    <td className="px-2 py-2">
                      {moveSourceId && moveTargetId
                        ? `${sourceName ?? "—"} → ${targetName ?? "—"}`
                        : (chosen?.locationName ?? "—")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="app-btn app-btn-secondary"
            onClick={() => setMoveRows((current) => [...current, blankMoveRow()])}
          >
            {t("locations.addRow")}
          </button>
          <button
            type="submit"
            disabled={saving || readyMoves.length === 0 || moveBlocked || duplicateMove}
            className="app-btn app-btn-primary"
          >
            {t("locations.moveBtn")}
          </button>
        </div>
      </form>
      </details>

      <details
        className="app-card overflow-hidden"
        open={logOpen}
        onToggle={(event) => setLogOpen(event.currentTarget.open)}
      >
        <summary className="cursor-pointer px-4 py-3 text-base font-medium">
          {t("locations.moveLog")}
        </summary>
        <div className="app-table-wrap border-t border-[var(--border)]">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-2)] px-3 py-2">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", t("history.docAll")],
                ["minus", t("field.mmMinus")],
                ["plus", t("field.mmPlus")],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={mmFilter === value ? "app-btn app-btn-primary" : "app-btn app-btn-secondary"}
                onClick={() => setMmFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            className="app-input max-w-xs"
            value={logQuery}
            onChange={(e) => setLogQuery(e.target.value)}
            placeholder={t("filter.searchPlaceholder")}
          />
        </div>
        <table className="app-table">
          <thead>
            <tr>
              <th className="px-3 py-2 font-medium">{t("field.movementType")}</th>
              <th className="px-3 py-2 font-medium">{t("locations.move")}</th>
              <th className="px-3 py-2 font-medium">{t("field.date")}</th>
              <th className="px-3 py-2 font-medium">{t("field.instance")}</th>
              <th className="px-3 py-2 font-medium">{t("field.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {visibleLog.length === 0 ? (
              <tr>
                <td colSpan={5} className="app-muted px-3 py-4">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              visibleLog.map(({ rows, side }) => {
                const first = rows[0];
                if (!first) return null;
                const warehouse =
                  side === "plus" ? first.toLocationName : first.fromLocationName;
                return (
                  <tr key={`${first.id}-${side}`} className="border-t border-[var(--border)]">
                    <td className="px-3 py-2 whitespace-nowrap">
                      {side === "plus" ? t("field.mmPlus") : t("field.mmMinus")}
                    </td>
                    <td className="px-3 py-2">{warehouse ?? "—"}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{first.createdAt}</td>
                    <td className="px-3 py-2">
                      {rows.length === 1 ? (
                        <>
                          <button
                            type="button"
                            className="text-left text-[var(--accent)] hover:underline"
                            onClick={() => void openLogItem(first)}
                          >
                            {first.instanceNumber}
                          </button>
                          <div className="app-muted text-xs">{first.productName}</div>
                        </>
                      ) : (
                        <>
                          <div>{t("locations.moveCount", { count: rows.length })}</div>
                          <ul className="mt-1 space-y-0.5">
                            {rows.map((row) => (
                              <li key={row.id}>
                                <button
                                  type="button"
                                  className="text-left text-[var(--accent)] hover:underline"
                                  onClick={() => void openLogItem(row)}
                                >
                                  {row.instanceNumber}
                                </button>
                                <span className="app-muted text-xs"> · {row.productName}</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-3">
                        {rows.length === 1 ? (
                          <button
                            type="button"
                            className="text-[var(--accent)] hover:underline"
                            onClick={() => void openLogItem(first)}
                          >
                            {t("locations.openItem")}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="text-[var(--accent)] hover:underline disabled:opacity-50"
                          disabled={saving}
                          onClick={() => void undoMove(rows)}
                        >
                          {t("locations.undoMove")}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        </div>
      </details>

      <details
        className="app-card overflow-hidden"
        open={warehouseOpen}
        onToggle={(event) => setWarehouseOpen(event.currentTarget.open)}
      >
      <summary className="cursor-pointer px-4 py-3 text-base font-medium">
        {editingId === null
          ? t("locations.new")
          : t("locations.renameTitle", { id: editingId })}
      </summary>
      <div className="grid border-t border-[var(--border)] md:grid-cols-2">
      <form
        onSubmit={onSubmit}
        className="grid gap-3 p-4 md:grid-cols-2"
      >
        <Field label={t("field.warehouseNumber")}>
          <input
            className={inputClass}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={t("setup.warehouseNumberPlaceholder")}
            required
          />
        </Field>
        <Field label={t("field.name")}>
          <input
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("locations.namePlaceholder")}
            required
          />
        </Field>
        <Field label={t("field.parentWarehouse")}>
          <select
            className={inputClass}
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
          >
            <option value="">{t("common.none")}</option>
            {locations
              .filter((location) => location.id !== editingId)
              .map((location) => (
                <option key={location.id} value={location.id}>
                  {locationLabel(location)}
                </option>
              ))}
          </select>
        </Field>
        <Field label={t("field.notes")}>
          <textarea
            className={inputClass}
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
        <label className="flex items-start gap-2 text-sm md:col-span-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={promo}
            onChange={(e) => setPromo(e.target.checked)}
          />
          <span>
            {t("locations.promo")}
            <span className="app-muted mt-1 block">{t("locations.promoHint")}</span>
          </span>
        </label>
        <div className="md:col-span-2 flex gap-2">
          <button
            type="submit"
            disabled={saving}
            className="app-btn app-btn-primary"
          >
            {editingId === null ? t("common.add") : t("common.save")}
          </button>
          {editingId !== null ? (
            <button
              type="button"
              onClick={resetForm}
              className="app-btn app-btn-secondary"
            >
              {t("common.cancel")}
            </button>
          ) : null}
        </div>
      </form>
        <div className="space-y-3 border-t border-[var(--border)] p-4 md:border-l md:border-t-0">
          <div>
            <p className="font-medium">{t("type.customTitle")}</p>
            <p className="app-muted mt-1 text-sm">{t("type.customHint")}</p>
          </div>
          <form
            onSubmit={(event) => void onAddCustomType(event)}
            className="flex flex-wrap items-end gap-2"
          >
            <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-sm">
              <span className="app-muted">
                {t("type.customName")} <InfoHover text={t("type.customNameHint")} />
              </span>
              <input
                className={inputClass}
                value={customTypeName}
                onChange={(e) => setCustomTypeName(e.target.value)}
                placeholder={t("type.customName")}
                required
              />
            </label>
            <button
              type="submit"
              className="app-btn app-btn-primary"
              disabled={saving || !customTypeName.trim()}
            >
              {t("type.customAdd")}
            </button>
          </form>
          {customTypes.length === 0 ? (
            <p className="app-muted text-sm">{t("type.customEmpty")}</p>
          ) : (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-sm">
                <span className="app-muted">{t("type.customPick")}</span>
                <select
                  className={inputClass}
                  value={customTypePick}
                  onChange={(e) => setCustomTypePick(e.target.value)}
                >
                  {customTypes.map((row) => (
                    <option key={row.id} value={String(row.id)}>
                      {row.name}
                      {row.used > 0 ? ` (${row.used})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="app-btn app-btn-danger"
                onClick={() => {
                  const row = customTypes.find((item) => String(item.id) === customTypePick);
                  if (row) void onDeleteCustomType(row);
                }}
              >
                {t("common.delete")}
              </button>
            </div>
          )}
        </div>
      </div>
      </details>

      {selected ? (
        <ItemDetailModal
          item={selected}
          onClose={() => {
            itemDetailSlot.release(closeSelected.current);
            setSelected(null);
          }}
          onChanged={(next) => {
            if (next) setSelected(next);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

const inputClass = "app-input";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="app-muted">{label}</span>
      {children}
    </label>
  );
}

function conditionLabel(
  label: string | null | undefined,
  t: (key: MessageKey) => string,
): string {
  return conditionDisplay(label, t);
}
