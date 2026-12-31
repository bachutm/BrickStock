import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { SortTh, useClientSort } from "../../components/SortTh";
import { useConfirm } from "../../components/ConfirmDialog";
import { FilterToolbar } from "../../components/FilterToolbar";
import { StatusOk } from "../../components/StatusOk";
import { type MessageKey, useI18n } from "../../i18n";
import { errorMessage } from "../../lib/api";
import { useDataReload } from "../../lib/dataEvents";
import { formatDate } from "../../lib/date";
import { listCustomers } from "../../lib/customersApi";
import { listInventory } from "../../lib/inventoryApi";
import { listLocations } from "../../lib/locationsApi";
import { matchMoveQuery, suggestMoveItems } from "../../lib/moveMatch";
import { takePhoneSaleCodes } from "../../lib/phoneSaleCode";
import { useMoney } from "../../lib/CurrencyProvider";
import { MONEY_INPUT_MAX_LEN, limitMoneyDraft } from "../../lib/money";
import { createSale, getSale, listSales, undoSale, updateSale } from "../../lib/salesApi";
import {
  deleteSaleDraft,
  listSaleDrafts,
  saveSaleDraft,
  type PlannedSale,
} from "../../lib/saleDraft";
import {
  EMPTY_SELLER,
  feeAmounts,
  isAllegroSmartShipping,
  platformShippingGrosze,
  getPlatformFees,
  getSalesChannels,
  getSellerProfile,
  type PlatformFee,
  type SellerProfile,
} from "../../lib/settingsApi";
import { AddressFields } from "../../components/AddressFields";
import { InstanceAppLink } from "../../components/InstanceAppLink";
import { NameWarehouseLink } from "../../components/NameWarehouseLink";
import { SkuLink } from "../../components/SkuLink";
import { formatPostalAddress } from "../../lib/address";
import type { InventoryItem } from "../../types/inventory";
import {
  computeRealizedResult,
  type CustomerView,
  type SaleDetail,
  type SaleLine,
  type SaleSummary,
} from "../../types/sale";
import { printWarehouseIssue, wzDocumentHtml, type WzPrintInput } from "./printWz";
import { PaperPreview } from "../../components/PaperPreview";

type Draft = {
  inventoryItemId: string;
  saleDate: string;
  channel: string;
  salePrice: string;
  commission: string;
  shipping: string;
  packaging: string;
  other: string;
  notes: string;
  giftIds: string[];
  extraIds: string[];
  extraPrices: Record<string, string>;
  payment: string;
  shippingMethod: string;
  saleKind: string;
  shippingCharged: string;
  customerId: string;
  customerName: string;
  nick: string;
  company: string;
  phone: string;
  email: string;
  address: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  shippingNote: string;
  nip: string;
};

const emptyDraft = (): Draft => ({
  inventoryItemId: "",
  saleDate: new Date().toISOString().slice(0, 10),
  channel: "",
  salePrice: "",
  commission: "0",
  shipping: "0",
  packaging: "0",
  other: "0",
  notes: "",
  giftIds: [],
  extraIds: [],
  extraPrices: {},
  payment: "",
  shippingMethod: "",
  saleKind: "UNREGISTERED_ACTIVITY",
  shippingCharged: "0",
  customerId: "",
  customerName: "",
  nick: "",
  company: "",
  phone: "",
  email: "",
  address: "",
  street: "",
  postalCode: "",
  city: "",
  country: "",
  shippingNote: "",
  nip: "",
});

function moneyText(grosze: number): string {
  return (grosze / 100).toFixed(2).replace(".", ",");
}

function applyPlatformFees(
  draft: Draft,
  fees: PlatformFee[],
  parse: (input: string) => number | string,
): Draft {
  const fee = fees.find((row) => row.name.toLowerCase() === draft.channel.trim().toLowerCase());
  if (!fee) return draft;
  const sale = parse(draft.salePrice.trim() || "0");
  if (typeof sale !== "number") return draft;
  const amounts = feeAmounts(fee, sale);
  const zero = (value: string) => {
    const parsed = parse(value.trim() || "0");
    return parsed === 0;
  };
  const shippingNow = parse(draft.shipping.trim() || "0");
  const allegro = fee.name.toLowerCase() === "allegro";
  const refillShipping =
    zero(draft.shipping) ||
    (allegro && typeof shippingNow === "number" && isAllegroSmartShipping(shippingNow));
  return {
    ...draft,
    commission: zero(draft.commission)
      ? moneyText(amounts.commissionGrosze + amounts.paymentGrosze)
      : draft.commission,
    shipping: refillShipping ? moneyText(platformShippingGrosze(fee, sale)) : draft.shipping,
    packaging: zero(draft.packaging) ? moneyText(fee.packagingGrosze) : draft.packaging,
    other: zero(draft.other) ? moneyText(fee.otherGrosze) : draft.other,
  };
}

function draftFromSale(sale: SaleSummary, customer: CustomerView | null): Draft {
  return {
    inventoryItemId: String(sale.inventoryItemId),
    saleDate: sale.saleDate,
    channel: sale.channel ?? "",
    salePrice: moneyText(sale.salePriceGrosze),
    commission: moneyText(sale.commissionGrosze),
    shipping: moneyText(sale.shippingCostGrosze),
    packaging: moneyText(sale.packagingCostGrosze),
    other: moneyText(sale.otherCostsGrosze),
    notes: sale.notes ?? "",
    giftIds: [],
    extraIds: [],
    extraPrices: {},
    payment: sale.paymentMethod ?? "",
    shippingMethod: sale.shippingMethod ?? "",
    saleKind: sale.saleKind === "PRIVATE_ASSET" ? "PRIVATE_ASSET" : "UNREGISTERED_ACTIVITY",
    shippingCharged: moneyText(sale.shippingChargedGrosze ?? 0),
    customerId: customer ? String(customer.id) : sale.customerId ? String(sale.customerId) : "",
    customerName: customer?.name ?? sale.customerName ?? "",
    nick: customer?.nick ?? "",
    company: customer?.company ?? "",
    phone: customer?.phone ?? "",
    email: customer?.email ?? "",
    address: customer?.address ?? "",
    street: customer?.street ?? "",
    postalCode: customer?.postalCode ?? "",
    city: customer?.city ?? "",
    country: customer?.country ?? "",
    shippingNote: customer?.shippingNote ?? "",
    nip: customer?.nip ?? "",
  };
}

function withSaleItem(current: Draft, item: InventoryItem, priceText: string): Draft {
  const id = String(item.id);
  if (!current.inventoryItemId) {
    return {
      ...current,
      inventoryItemId: id,
      salePrice: current.salePrice || priceText,
    };
  }
  if (current.inventoryItemId === id || current.extraIds.includes(id)) return current;
  return {
    ...current,
    extraIds: [...current.extraIds, id],
    extraPrices: { ...current.extraPrices, [id]: current.extraPrices[id] ?? priceText },
  };
}

function withoutSaleItem(current: Draft, id: string): Draft {
  if (current.inventoryItemId !== id) {
    const extraPrices = { ...current.extraPrices };
    delete extraPrices[id];
    return {
      ...current,
      extraIds: current.extraIds.filter((value) => value !== id),
      extraPrices,
    };
  }
  const [nextMain, ...rest] = current.extraIds;
  const extraPrices = { ...current.extraPrices };
  const moved = nextMain ? extraPrices[nextMain] : "";
  if (nextMain) delete extraPrices[nextMain];
  return {
    ...current,
    inventoryItemId: nextMain ?? "",
    salePrice: nextMain ? moved || "" : "",
    extraIds: rest,
    extraPrices,
  };
}

export function SalesPage({ active = true }: { active?: boolean }) {
  const { format, parse, field } = useMoney();
  const { t } = useI18n();
  const { confirm, dialog } = useConfirm();
  const [sellable, setSellable] = useState<InventoryItem[]>([]);
  const [promoIds, setPromoIds] = useState<Set<number>>(new Set());
  const [sales, setSales] = useState<SaleSummary[]>([]);
  const saleSort = useClientSort<{ sale: SaleSummary; kind: "wz" | "pr" }>();
  const [customers, setCustomers] = useState<CustomerView[]>([]);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingInput, setPendingInput] = useState<Parameters<typeof createSale>[0] | null>(null);
  const [pendingResult, setPendingResult] = useState(0);
  const [editing, setEditing] = useState<SaleSummary | null>(null);
  const [editLines, setEditLines] = useState<SaleLine[]>([]);
  const [preview, setPreview] = useState<SaleDetail | null>(null);
  const [previewKind, setPreviewKind] = useState<"wz" | "pr">("wz");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [saleStep, setSaleStep] = useState(0);
  const [planned, setPlanned] = useState<PlannedSale<Draft>[]>([]);
  const [plannedId, setPlannedId] = useState<string | null>(null);
  useEffect(() => {
    if (!active) setFormOpen(false);
  }, [active]);
  const [itemQuery, setItemQuery] = useState("");
  const phoneCodes = useRef<string[]>([]);
  const [phoneTick, setPhoneTick] = useState(0);
  useEffect(() => {
    function onPhoneCode() {
      const codes = takePhoneSaleCodes();
      if (codes.length === 0) return;
      phoneCodes.current.push(...codes);
      setEditing(null);
      setFormOpen(true);
      setSaleStep(0);
      setPhoneTick((value) => value + 1);
    }
    onPhoneCode();
    window.addEventListener("brickstock-sale-code", onPhoneCode);
    return () => window.removeEventListener("brickstock-sale-code", onPhoneCode);
  }, []);
  const [saleQuery, setSaleQuery] = useState("");
  const [docFilter, setDocFilter] = useState("");
  const [seller, setSeller] = useState<SellerProfile>(EMPTY_SELLER);
  const [saleChannels, setSaleChannels] = useState<string[]>([]);
  const [platformFees, setPlatformFees] = useState<PlatformFee[]>([]);

  const selected = useMemo(
    () => sellable.find((item) => String(item.id) === draft.inventoryItemId) ?? null,
    [sellable, draft.inventoryItemId],
  );
  const mainItems = useMemo(
    () => sellable.filter((item) => !promoIds.has(item.locationId ?? -1)),
    [sellable, promoIds],
  );
  const giftItems = useMemo(
    () => sellable.filter((item) => promoIds.has(item.locationId ?? -1)),
    [sellable, promoIds],
  );
  const freeItems = useMemo(() => {
    const taken = new Set([draft.inventoryItemId, ...draft.extraIds]);
    return mainItems.filter((item) => !taken.has(String(item.id)));
  }, [mainItems, draft.inventoryItemId, draft.extraIds]);
  function addPicked(item: InventoryItem) {
    const price = item.marketValueGrosze > 0 ? limitMoneyDraft(format(item.marketValueGrosze)) : "";
    setDraft((current) => withSaleItem(current, item, price));
    setItemQuery("");
  }
  useEffect(() => {
    const codes = phoneCodes.current.splice(0);
    if (codes.length === 0 || mainItems.length === 0) {
      if (codes.length > 0) phoneCodes.current.unshift(...codes);
      return;
    }
    const matches = codes
      .map((code) => matchSaleCode(code, mainItems))
      .filter((item): item is InventoryItem => item != null);
    if (matches.length === 0) return;
    setDraft((current) =>
      matches.reduce((next, item) => {
        const price = item.marketValueGrosze > 0 ? limitMoneyDraft(format(item.marketValueGrosze)) : "";
        return withSaleItem(next, item, price);
      }, current),
    );
    setFormOpen(true);
  }, [mainItems, phoneTick, format]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [inStock, saleRows, customerRows, locationRows, sellerRow, channelRow, feeRow] = await Promise.all([
        listInventory({ status: "IN_STOCK" }),
        listSales(500),
        listCustomers(),
        listLocations(),
        getSellerProfile(),
        getSalesChannels(),
        getPlatformFees(),
      ]);
      setSellable(
        [...inStock].sort((a, b) => a.instanceNumber.localeCompare(b.instanceNumber)),
      );
      setPromoIds(
        new Set(locationRows.filter((row) => row.kind === "PROMO").map((row) => row.id)),
      );
      setSales(saleRows);
      setSeller(sellerRow);
      setSaleChannels(channelRow.channels);
      setPlatformFees(feeRow.fees);
      setCustomers(customerRows);
      setDraft((current) => {
        if (!current.customerId) return current;
        const still = customerRows.some((row) => String(row.id) === current.customerId);
        if (still) return current;
        return {
          ...current,
          customerId: "",
          customerName: "",
          nick: "",
          company: "",
          phone: "",
          email: "",
          address: "",
          street: "",
          postalCode: "",
          city: "",
          country: "",
          shippingNote: "",
          nip: "",
        };
      });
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

  const refreshPlanned = useCallback(async () => {
    setPlanned(await listSaleDrafts<Draft>());
  }, []);

  useEffect(() => {
    void refreshPlanned();
  }, [refreshPlanned]);

  useEffect(() => {
    if (editing || !formOpen) return;
    if (!draft.inventoryItemId && !draft.customerName.trim() && draft.extraIds.length === 0) return;
    void saveSaleDraft(draft, saleStep, plannedId).then((id) => {
      setPlannedId((current) => current ?? id);
      void refreshPlanned();
    });
  }, [draft, saleStep, editing, formOpen, plannedId, refreshPlanned]);

  function parseMoneyField(value: string, label: string): number | string {
    const parsed = parse(value.trim() || "0");
    if (typeof parsed === "string") {
      return `${label}: ${t(parsed as MessageKey)}`;
    }
    return parsed;
  }

  function buildInput(
    source: Draft,
    inventoryItemId: number,
  ): Parameters<typeof createSale>[0] | string {
    if (!source.customerName.trim() && !source.customerId) {
      return t("err.customerName");
    }
    const salePrice = parseMoneyField(source.salePrice, field("field.salePrice"));
    const commission = parseMoneyField(source.commission, field("field.commission"));
    const shipping = parseMoneyField(source.shipping, field("field.shipping"));
    const packaging = parseMoneyField(source.packaging, field("field.packaging"));
    const other = parseMoneyField(source.other, field("field.otherCosts"));
    const shippingCharged = parseMoneyField(source.shippingCharged, t("field.buyerShipping"));
    for (const value of [salePrice, commission, shipping, packaging, other, shippingCharged]) {
      if (typeof value === "string") return value;
    }
    const extraItems: { inventoryItemId: number; salePriceGrosze: number }[] = [];
    for (const id of source.extraIds) {
      const price = parseMoneyField(source.extraPrices[id] ?? "0", field("field.salePrice"));
      if (typeof price === "string") return price;
      extraItems.push({ inventoryItemId: Number(id), salePriceGrosze: price });
    }
    const customerId = source.customerId ? Number(source.customerId) : null;
    return {
      inventoryItemId,
      saleDate: source.saleDate,
      channel: source.channel.trim() || null,
      salePriceGrosze: salePrice as number,
      commissionGrosze: commission as number,
      shippingCostGrosze: shipping as number,
      packagingCostGrosze: packaging as number,
      otherCostsGrosze: other as number,
      notes: source.notes.trim() || null,
      giftInventoryItemIds: source.giftIds.map((id) => Number(id)).filter((id) => id > 0),
      extraItems,
      paymentMethod: source.payment.trim() || null,
      shippingMethod: source.shippingMethod.trim() || null,
      saleKind: source.saleKind,
      shippingChargedGrosze: shippingCharged as number,
      customerId,
      customer: source.customerName.trim()
        ? {
            name: source.customerName.trim(),
            nick: source.nick.trim() || null,
            company: source.company.trim() || null,
            phone: source.phone.trim() || null,
            email: source.email.trim() || null,
            street: source.street.trim() || null,
            postalCode: source.postalCode.trim() || null,
            city: source.city.trim() || null,
            country: source.country.trim() || null,
            shippingNote: source.shippingNote.trim() || null,
            address:
              formatPostalAddress({
                street: source.street,
                postalCode: source.postalCode,
                city: source.city,
                country: source.country,
                address: source.address,
              }) || null,
            nip: source.nip.trim() || null,
            notes: null,
          }
        : null,
    };
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (editing) {
      void saveCorrection();
      return;
    }
    if (!selected) {
      setError(t("err.pickItem"));
      return;
    }
    const input = buildInput(draft, selected.id);
    if (typeof input === "string") {
      setError(input);
      return;
    }
    const result = computeRealizedResult({
      salePriceGrosze: input.salePriceGrosze,
      purchasePriceGrosze: selected.purchasePriceGrosze,
      commissionGrosze: input.commissionGrosze,
      shippingCostGrosze: input.shippingCostGrosze,
      packagingCostGrosze: input.packagingCostGrosze,
      otherCostsGrosze: input.otherCostsGrosze,
    });
    const extraResult = (input.extraItems ?? []).reduce((sum, line) => {
      const item = sellable.find((row) => row.id === line.inventoryItemId);
      return sum + line.salePriceGrosze - (item?.purchasePriceGrosze ?? 0);
    }, 0);
    setPendingInput(input);
    setPendingResult(result + extraResult);
    setConfirmOpen(true);
    setError(null);
  }

  async function confirmSale() {
    if (!pendingInput) return;
    setSaving(true);
    try {
      const created = await createSale(pendingInput);
      setConfirmOpen(false);
      setPendingInput(null);
      setDraft(emptyDraft());
      setItemQuery("");
      setFormOpen(false);
      if (plannedId) void deleteSaleDraft(plannedId).then(() => refreshPlanned());
      setPlannedId(null);
      setPreview(created);
      setPreviewKind("wz");
      setMessage(
        t("sales.savedWithIssue", {
          number: created.sale.issueNumber ?? String(created.sale.id),
        }),
      );
      await load();
    } catch (err) {
      setError(errorMessage(err));
      setConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function openEdit(sale: SaleSummary) {
    try {
      const detail = await getSale(sale.id);
      const paid = (detail.lines ?? []).filter((line) => line.salePriceGrosze > 0);
      const main = paid.find((line) => line.inventoryItemId === detail.sale.inventoryItemId) ?? paid[0];
      const extras = paid.filter((line) => line.inventoryItemId !== (main?.inventoryItemId ?? detail.sale.inventoryItemId));
      setEditing(detail.sale);
      setDraft({
        ...draftFromSale(detail.sale, detail.customer),
        salePrice: moneyText(main?.salePriceGrosze ?? detail.sale.salePriceGrosze),
        extraIds: extras.map((line) => String(line.inventoryItemId)),
        extraPrices: Object.fromEntries(
          extras.map((line) => [String(line.inventoryItemId), moneyText(line.salePriceGrosze)]),
        ),
      });
      setEditLines(detail.lines ?? []);
      setFormOpen(true);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setEditLines([]);
    setDraft(emptyDraft());
    setItemQuery("");
    setSaleStep(0);
    setPlannedId(null);
  }

  function goNext(event: MouseEvent<HTMLButtonElement>) {
    const form = event.currentTarget.form;
    if (form && !form.reportValidity()) return;
    if (saleStep === 0) {
      if (!draft.inventoryItemId) {
        setError(t("err.pickItem"));
        return;
      }
      if (!draft.salePrice.trim()) {
        setError(t("err.amountRequired"));
        return;
      }
      for (const id of draft.extraIds) {
        if (!draft.extraPrices[id]?.trim()) {
          setError(t("err.amountRequired"));
          return;
        }
      }
    }
    setError(null);
    if (saleStep === 1) {
      form?.requestSubmit();
      return;
    }
    setSaleStep(1);
  }

  async function saveCorrection() {
    if (!editing) return;
    const input = buildInput(draft, editing.inventoryItemId);
    if (typeof input === "string") {
      setError(input);
      return;
    }
    setSaving(true);
    try {
      const updated = await updateSale(editing.id, input);
      closeForm();
      setPreview(updated);
      setPreviewKind("wz");
      setMessage(t("msg.saleUpdated", { id: editing.instanceNumber }));
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function onUndo(sale: SaleSummary) {
    const ok = await confirm({
      title: t("sales.undoTitle"),
      message: t("confirm.undoSaleMsg", { id: sale.instanceNumber }),
      confirmLabel: t("common.undo"),
      danger: true,
    });
    if (!ok) return;
    setSaving(true);
    try {
      await undoSale(sale.id);
      setMessage(t("msg.saleUndone", { id: sale.instanceNumber }));
      setError(null);
      if (preview?.sale.id === sale.id) setPreview(null);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function wzInput(detail: SaleDetail, kind: "wz" | "pr" = "wz"): WzPrintInput {
    const asPr = kind === "pr";
    return {
      title: asPr ? t("sales.docPr") : t("sales.issueDoc"),
      issueNumber: asPr
        ? (detail.sale.reverseNumber ?? `PR #${detail.sale.id}`)
        : saleDocLabel(detail.sale.issueNumber),
      saleDate: formatDate(detail.sale.saleDate),
      instanceNumber: detail.sale.instanceNumber,
      productName: detail.sale.productName,
      productSku: detail.sale.productSku,
      salePrice: format(detail.sale.salePriceGrosze),
      skuLabel: t("field.sku"),
      itemLabel: t("field.instance"),
      qtyLabel: t("field.qty"),
      priceLabel: t("common.price"),
      buyerLabel: t("sales.buyer"),
      customerName: [
        detail.customer?.company,
        detail.customer?.name ?? detail.sale.customerName ?? "—",
      ]
        .filter(Boolean)
        .join("\n"),
      phone: detail.customer?.phone,
      email: detail.customer?.email,
      address: formatPostalAddress(detail.customer ?? {}),
      nip: detail.customer?.nip,
      issuerLabel: t("sales.issuer"),
      sellerName: seller.name,
      sellerAddress: formatPostalAddress(seller) || seller.address,
      sellerNip: seller.nip,
      sellerPhone: seller.phone,
      sellerEmail: seller.email,
      platformLabel: t("field.channel"),
      platform: detail.sale.channel,
      paymentLabel: t("field.payment"),
      payment: detail.sale.paymentMethod,
      shippingLabel: t("field.shippingMethod"),
      shipping: detail.sale.shippingMethod,
      lines: (detail.lines ?? []).map((line) => ({
        sku: line.productSku,
        instance: `${line.instanceNumber} — ${line.productName}`,
        price: format(line.salePriceGrosze),
      })),
      gifts: (detail.gifts ?? []).map((gift) => ({
        sku: gift.productSku,
        instance: `${gift.instanceNumber} — ${gift.productName}`,
      })),
      giftLabel: format(0),
    };
  }

  async function openPreview(sale: SaleSummary, kind: "wz" | "pr") {
    try {
      const detail = await getSale(sale.id);
      setPreview(detail);
      setPreviewKind(kind);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  function onPrint(detail: SaleDetail) {
    printWarehouseIssue(wzInput(detail, previewKind));
  }

  const visibleSales = useMemo(() => {
    const q = saleQuery.trim().toLowerCase();
    const rows: { sale: SaleSummary; kind: "wz" | "pr" }[] = [];
    const sorted = [...sales].sort(
      (a, b) => b.saleDate.localeCompare(a.saleDate) || b.id - a.id,
    );
    for (const sale of sorted) {
      const hay = [
        sale.issueNumber ?? "",
        sale.reverseNumber ?? "",
        sale.instanceNumber,
        sale.productName,
        sale.productSku,
        sale.customerName ?? "",
        sale.channel ?? "",
      ]
        .join(" ")
        .toLowerCase();
      if (q && !hay.includes(q)) continue;
      if (docFilter !== "pr") rows.push({ sale, kind: "wz" });
      if (sale.reversedAt && docFilter !== "wz") rows.push({ sale, kind: "pr" });
    }
    return rows;
  }, [sales, saleQuery, docFilter]);

  function pickCustomer(id: string) {
    const found = customers.find((row) => String(row.id) === id) ?? null;
    setDraft({
      ...draft,
      customerId: id,
      customerName: found?.name ?? "",
      nick: found?.nick ?? "",
      company: found?.company ?? "",
      phone: found?.phone ?? "",
      email: found?.email ?? "",
      address: found?.address ?? "",
      street: found?.street ?? "",
      postalCode: found?.postalCode ?? "",
      city: found?.city ?? "",
      country: found?.country ?? "",
      shippingNote: found?.shippingNote ?? "",
      nip: found?.nip ?? "",
    });
  }

  const showItems = editing != null || saleStep === 0;
  const showPayer = editing != null || saleStep === 1;
  const showRest = editing != null || saleStep === 1;
  const stepLabels = [t("sales.stepItems"), t("sales.stepPayer")];

  return (
    <div className="flex flex-col gap-6">
      {dialog}
      <StatusOk tone="error" text={error} onClose={() => setError(null)} />
      <StatusOk text={message} onClose={() => setMessage(null)} />

      <div className="app-card overflow-hidden">
        <button
          type="button"
          className={`app-disclosure${formOpen ? " is-open" : ""}`}
          aria-expanded={formOpen}
          onClick={() => {
            if (formOpen) setFormOpen(false);
            else {
              setSaleStep(0);
              setPlannedId(null);
              setDraft(emptyDraft());
              setFormOpen(true);
            }
          }}
        >
          <span>
            <span className="app-disclosure-title">
              {editing ? t("sales.editTitle") : t("sales.newTitle")}
            </span>
            <span className="app-disclosure-sub block">
              {editing
                ? `${editing.instanceNumber} — ${editing.productName}`
                : t("sales.subtitle")}
            </span>
          </span>
          <span className={`app-disclosure-chevron${formOpen ? " is-open" : ""}`} aria-hidden>
            ▸
          </span>
        </button>
        {formOpen ? (
      <form onSubmit={onSubmit} className="grid gap-3 border-t border-[var(--border)] p-4 md:grid-cols-3">
        {editing == null ? (
          <div className="md:col-span-3 flex flex-wrap gap-2">
            {stepLabels.map((label, index) => (
              <button
                key={label}
                type="button"
                className={`app-btn ${index === saleStep ? "app-btn-primary" : "app-btn-secondary"}`}
                disabled={index > saleStep}
                onClick={() => setSaleStep(index)}
              >
                {index + 1}. {label}
              </button>
            ))}
          </div>
        ) : null}
        {showItems ? (
          <>
            {editing ? (
              <h3 className="md:col-span-3 text-sm font-semibold">{t("sales.stepItems")}</h3>
            ) : null}
        {editing ? (
          <div className="sale-lines md:col-span-3 text-sm">
            <span className="app-muted">{t("sales.pickedItems")}</span>
            {(editLines.length > 0
              ? editLines.filter((line) => line.salePriceGrosze > 0)
              : [
                  {
                    inventoryItemId: editing.inventoryItemId,
                    instanceNumber: editing.instanceNumber,
                    productSku: editing.productSku,
                    productName: editing.productName,
                    salePriceGrosze: editing.salePriceGrosze,
                  },
                ]
            ).map((line) => {
              const id = String(line.inventoryItemId);
              const main = id === draft.inventoryItemId;
              const price = main ? draft.salePrice : draft.extraPrices[id] ?? "";
              return (
                <div key={id} className="sale-line">
                  <span className="sale-line-name">
                    {line.instanceNumber} — {line.productName}
                  </span>
                  <input
                    className="app-input"
                    inputMode="decimal"
                    aria-label={field("field.salePrice")}
                    value={price}
                    onChange={(event) => {
                      const next = limitMoneyDraft(event.target.value);
                      setDraft((current) =>
                        main
                          ? applyPlatformFees({ ...current, salePrice: next }, platformFees, parse)
                          : {
                              ...current,
                              extraPrices: { ...current.extraPrices, [id]: next },
                            },
                      );
                    }}
                    maxLength={MONEY_INPUT_MAX_LEN}
                    required
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="md:col-span-3">
          <Field label={t("sales.addItem")}>
            <select
              className="app-input"
              value=""
              onChange={(e) => {
                const item = freeItems.find((row) => String(row.id) === e.target.value);
                if (item) addPicked(item);
              }}
              required={!draft.inventoryItemId}
            >
              <option value="">{t("common.select")}</option>
              {freeItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.instanceNumber} — {item.productName} · zakup{" "}
                  {format(item.purchasePriceGrosze)}
                </option>
              ))}
            </select>
            <input
              className="app-input mt-2"
              value={itemQuery}
              onChange={(e) => {
                const value = e.target.value;
                setItemQuery(value);
                const match = matchMoveQuery(value, freeItems);
                if (match.status === "one") {
                  const item = freeItems.find((row) => row.id === match.item.id);
                  if (item) addPicked(item);
                }
              }}
              placeholder={t("sales.pickItemHint")}
            />
            {itemQuery.trim() && matchMoveQuery(itemQuery, freeItems).status === "many" ? (
              <div className="mt-1 flex flex-col gap-1">
                {suggestMoveItems(itemQuery, freeItems).items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="text-left text-sm text-[var(--accent)] hover:underline"
                    onClick={() => {
                      const found = freeItems.find((row) => row.id === item.id);
                      if (found) addPicked(found);
                    }}
                  >
                    {item.instanceNumber} — {item.productName} · {item.productSku}
                  </button>
                ))}
              </div>
            ) : null}
            <p className="app-muted mt-1 text-xs">{t("sales.addItemHint")}</p>
          </Field>
          </div>
        )}
        {!editing && (draft.inventoryItemId || draft.extraIds.length > 0) ? (
          <div className="sale-lines md:col-span-3 text-sm">
            <span className="app-muted">{t("sales.pickedItems")}</span>
            {[draft.inventoryItemId, ...draft.extraIds].filter(Boolean).map((id) => {
              const item = sellable.find((row) => String(row.id) === id);
              const main = id === draft.inventoryItemId;
              const price = main ? draft.salePrice : draft.extraPrices[id] ?? "";
              return (
                <div key={id} className="sale-line">
                  <span className="sale-line-name">
                    {item ? `${item.instanceNumber} — ${item.productName}` : id}
                  </span>
                  <input
                    className="app-input"
                    inputMode="decimal"
                    aria-label={field("field.salePrice")}
                    value={price}
                    onChange={(event) => {
                      const next = limitMoneyDraft(event.target.value);
                      setDraft((current) =>
                        main
                          ? applyPlatformFees({ ...current, salePrice: next }, platformFees, parse)
                          : {
                              ...current,
                              extraPrices: { ...current.extraPrices, [id]: next },
                            },
                      );
                    }}
                    maxLength={MONEY_INPUT_MAX_LEN}
                    required
                  />
                  <button
                    type="button"
                    className="app-btn app-btn-secondary"
                    onClick={() => setDraft((current) => withoutSaleItem(current, id))}
                  >
                    {t("common.delete")}
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
        {giftItems.length > 0 && editing == null ? (
          <div className="md:col-span-3 flex flex-col gap-1 text-sm">
            <span className="app-muted">{t("sales.gifts")}</span>
            <span className="app-muted text-xs">{t("sales.giftsHint")}</span>
            {giftItems.map((item) => {
              const id = String(item.id);
              const checked = draft.giftIds.includes(id);
              return (
                <label key={item.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setDraft({
                        ...draft,
                        giftIds: checked
                          ? draft.giftIds.filter((value) => value !== id)
                          : [...draft.giftIds, id],
                      })
                    }
                  />
                  {item.instanceNumber} — {item.productName}
                  {item.locationName ? ` · ${item.locationName}` : ""}
                </label>
              );
            })}
          </div>
        ) : null}
        {selected ? (
          <p className="app-muted md:col-span-3 text-sm">
            {t("field.purchaseCost")}: {format(selected.purchasePriceGrosze)}
          </p>
        ) : null}
          </>
        ) : null}
        {showPayer ? (
          <>
            {editing ? (
              <h3 className="md:col-span-3 text-sm font-semibold">{t("sales.stepPayer")}</h3>
            ) : null}
        <Field label={t("sales.pickCustomer")}>
          <select
            className="app-input"
            value={draft.customerId}
            onChange={(e) => pickCustomer(e.target.value)}
          >
            <option value="">{t("sales.newCustomer")}</option>
            {customers
              .filter((row) => !row.banned)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {row.nick ? `${row.nick} · ${row.name}` : row.name}
                </option>
              ))}
          </select>
        </Field>
        <Field label={`${t("field.customerName")} *`}>
          <input
            className="app-input"
            value={draft.customerName}
            onChange={(e) => setDraft({ ...draft, customerName: e.target.value })}
            required
          />
        </Field>
        <Field label={t("field.nick")}>
          <input
            className="app-input"
            value={draft.nick}
            onChange={(e) => setDraft({ ...draft, nick: e.target.value })}
          />
        </Field>
        <Field label={t("field.company")}>
          <input
            className="app-input"
            value={draft.company}
            onChange={(e) => setDraft({ ...draft, company: e.target.value })}
          />
        </Field>
        <Field label={t("field.phone")}>
          <input
            className="app-input"
            value={draft.phone}
            onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
          />
        </Field>
        <Field label={t("field.email")}>
          <input
            className="app-input"
            type="email"
            value={draft.email}
            onChange={(e) => setDraft({ ...draft, email: e.target.value })}
          />
        </Field>
        <AddressFields
          value={{
            street: draft.street,
            postalCode: draft.postalCode,
            city: draft.city,
            country: draft.country,
          }}
          onChange={(next) =>
            setDraft({
              ...draft,
              ...next,
              address: formatPostalAddress(next),
            })
          }
        />
        <Field label={t("field.shippingNote")}>
          <textarea
            className="app-input"
            rows={2}
            value={draft.shippingNote}
            onChange={(e) => setDraft({ ...draft, shippingNote: e.target.value })}
          />
        </Field>
        <Field label={t("field.nip")}>
          <input
            className="app-input"
            value={draft.nip}
            onChange={(e) => setDraft({ ...draft, nip: e.target.value })}
          />
        </Field>
          </>
        ) : null}
        {showRest ? (
          <>
            {editing ? (
              <h3 className="md:col-span-3 text-sm font-semibold">{t("sales.stepRest")}</h3>
            ) : null}
        <Field label={t("field.saleDate")}>
          <input
            className="app-input"
            type="date"
            value={draft.saleDate}
            onChange={(e) => setDraft({ ...draft, saleDate: e.target.value })}
            required
          />
        </Field>
        <Field label={t("field.channel")}>
          {saleChannels.length > 0 ? (
            <select
              className="app-input"
              value={draft.channel}
              onChange={(e) => setDraft(applyPlatformFees({ ...draft, channel: e.target.value }, platformFees, parse))}
            >
              <option value="">{t("common.none")}</option>
              {saleChannels.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
              {draft.channel && !saleChannels.includes(draft.channel) ? (
                <option value={draft.channel}>{draft.channel}</option>
              ) : null}
            </select>
          ) : (
            <input
              className="app-input"
              value={draft.channel}
              onChange={(e) => setDraft(applyPlatformFees({ ...draft, channel: e.target.value }, platformFees, parse))}
              placeholder={t("sales.channelPlaceholder")}
            />
          )}
        </Field>
        <Field label={t("field.payment")}>
          <input
            className="app-input"
            value={draft.payment}
            onChange={(e) => setDraft({ ...draft, payment: e.target.value })}
            placeholder={t("sales.paymentPlaceholder")}
          />
        </Field>
        <Field label={t("field.shippingMethod")}>
          <input
            className="app-input"
            value={draft.shippingMethod}
            onChange={(e) => setDraft({ ...draft, shippingMethod: e.target.value })}
            placeholder={t("sales.shippingPlaceholder")}
          />
        </Field>
        <Field label={field("field.commission")}>
          <input
            className="app-input"
            value={draft.commission}
            onChange={(e) =>
              setDraft({ ...draft, commission: limitMoneyDraft(e.target.value) })
            }
            maxLength={MONEY_INPUT_MAX_LEN}
          />
        </Field>
        <Field label={t("field.saleKind")}>
          <select
            className="app-input"
            value={draft.saleKind}
            onChange={(e) => setDraft({ ...draft, saleKind: e.target.value })}
          >
            <option value="UNREGISTERED_ACTIVITY">{t("sale.kind.dn")}</option>
            <option value="PRIVATE_ASSET">{t("sale.kind.private")}</option>
          </select>
        </Field>
        <Field label={t("field.buyerShipping")}>
          <input
            className="app-input"
            value={draft.shippingCharged}
            onChange={(e) =>
              setDraft({ ...draft, shippingCharged: limitMoneyDraft(e.target.value) })
            }
            maxLength={MONEY_INPUT_MAX_LEN}
          />
        </Field>
        <Field label={field("field.shipping")}>
          <input
            className="app-input"
            value={draft.shipping}
            onChange={(e) =>
              setDraft({ ...draft, shipping: limitMoneyDraft(e.target.value) })
            }
            maxLength={MONEY_INPUT_MAX_LEN}
          />
        </Field>
        <Field label={field("field.packaging")}>
          <input
            className="app-input"
            value={draft.packaging}
            onChange={(e) =>
              setDraft({ ...draft, packaging: limitMoneyDraft(e.target.value) })
            }
            maxLength={MONEY_INPUT_MAX_LEN}
          />
        </Field>
        <Field label={field("field.otherCosts")}>
          <input
            className="app-input"
            value={draft.other}
            onChange={(e) =>
              setDraft({ ...draft, other: limitMoneyDraft(e.target.value) })
            }
            maxLength={MONEY_INPUT_MAX_LEN}
          />
        </Field>
        <Field label={t("field.notes")}>
          <textarea
            className="app-input"
            rows={2}
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
          />
        </Field>
          </>
        ) : null}
        <div className="md:col-span-3 flex flex-wrap gap-2">
          {editing == null && saleStep > 0 ? (
            <button
              type="button"
              className="app-btn app-btn-secondary"
              onClick={() => setSaleStep((step) => step - 1)}
            >
              {t("common.back")}
            </button>
          ) : null}
          {editing == null && saleStep < 1 ? (
            <button type="button" className="app-btn app-btn-primary" onClick={goNext}>
              {t("common.next")}
            </button>
          ) : (
            <button type="submit" className="app-btn app-btn-primary">
              {editing ? t("sales.saveCorrection") : t("sales.nextConfirm")}
            </button>
          )}
          <button
            type="button"
            className="app-btn app-btn-secondary"
            onClick={closeForm}
          >
            {t("common.cancel")}
          </button>
          {editing == null ? (
            <button
              type="button"
              className="app-btn app-btn-secondary"
              disabled={saving}
              onClick={() => {
                void saveSaleDraft(draft, saleStep, plannedId).then((id) => {
                  setPlannedId(id);
                  void refreshPlanned();
                  setMessage(t("msg.draftSaved"));
                });
              }}
            >
              {t("common.save")}
            </button>
          ) : null}
        </div>
      </form>
        ) : null}
      </div>

      <section className="app-card p-4">
        <h3 className="mb-3 font-medium">{t("sales.plannedTitle")}</h3>
        {planned.length === 0 ? (
          <p className="app-muted text-sm">{t("sales.plannedEmpty")}</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {planned.map((row) => {
              const item = sellable.find((entry) => String(entry.id) === row.draft.inventoryItemId);
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] px-3 py-2"
                >
                  <span>
                    {row.draft.saleDate} · {item?.instanceNumber ?? "—"} ·{" "}
                    {row.draft.customerName.trim() || "—"} · {row.draft.salePrice || "—"}
                  </span>
                  <span className="flex gap-2">
                    <button
                      type="button"
                      className="text-[var(--accent)] hover:underline"
                      onClick={() => {
                        setEditing(null);
                        setDraft(row.draft);
                        setSaleStep(Math.min(1, row.saleStep ?? 0));
                        setPlannedId(row.id);
                        setFormOpen(true);
                      }}
                    >
                      {t("sales.plannedOpen")}
                    </button>
                    <button
                      type="button"
                      className="text-[var(--danger)] hover:underline"
                      onClick={() => {
                        void deleteSaleDraft(row.id).then(() => {
                          if (plannedId === row.id) {
                            setFormOpen(false);
                            setPlannedId(null);
                            setDraft(emptyDraft());
                          }
                          void refreshPlanned();
                        });
                      }}
                    >
                      {t("sales.plannedDelete")}
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {preview ? (
        <PaperPreview
          title={
            previewKind === "pr"
              ? (preview.sale.reverseNumber ?? t("sales.docPr"))
              : saleDocLabel(preview.sale.issueNumber)
          }
          html={wzDocumentHtml(wzInput(preview, previewKind))}
          printLabel={previewKind === "pr" ? t("docs.print") : t("sales.printIssue")}
          onPrint={() => onPrint(preview)}
          onClose={() => setPreview(null)}
        />
      ) : null}

      <FilterToolbar
        query={saleQuery}
        onQueryChange={setSaleQuery}
        filters={[
          {
            id: "doc",
            label: t("field.docType"),
            value: docFilter,
            onChange: setDocFilter,
            pinned: true,
            options: [
              { value: "", label: t("history.docAll") },
              { value: "wz", label: t("sales.docWz") },
              { value: "pr", label: t("sales.docPr") },
            ],
          },
        ]}
      />

      <div className="app-table-wrap">
        <table className="app-table app-table-nowrap">
          <thead>
            <tr>
              {(
                [
                  ["doc", t("field.docType")],
                  ["date", t("field.date")],
                  ["instance", t("field.instance")],
                  ["sku", t("field.sku")],
                  ["name", t("field.name")],
                  ["customer", t("field.customer")],
                  ["price", t("common.price")],
                  ["result", t("common.result")],
                ] as const
              ).map(([key, label]) => (
                <SortTh
                  key={key}
                  label={label}
                  hint={t("field.sortHint")}
                  active={saleSort.spec?.key === key}
                  onClick={() => saleSort.toggle(key)}
                />
              ))}
              <th>{t("field.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} className="app-muted">
                  {t("common.loading")}
                </td>
              </tr>
            ) : visibleSales.length === 0 ? (
              <tr>
                <td colSpan={9} className="app-muted">
                  {t("common.empty")}
                </td>
              </tr>
            ) : (
              saleSort
                .apply(visibleSales, ({ sale, kind }, key) =>
                  key === "date"
                    ? sale.saleDate
                    : key === "instance"
                      ? sale.instanceNumber
                      : key === "sku"
                        ? sale.productSku
                        : key === "name"
                          ? sale.productName
                          : key === "customer"
                            ? sale.customerName ?? ""
                            : key === "price"
                              ? sale.salePriceGrosze
                              : key === "result"
                                ? sale.resultGrosze
                                : kind === "pr"
                                  ? sale.reverseNumber ?? ""
                                  : sale.issueNumber ?? "",
                )
                .map(({ sale, kind }) => (
                <tr key={`${sale.id}-${kind}`}>
                  <td className="font-medium">
                    {kind === "pr"
                      ? (sale.reverseNumber ?? t("sales.docPr"))
                      : saleDocLabel(sale.issueNumber)}
                  </td>
                  <td>{formatDate(sale.saleDate)}</td>
                  <td>
                    <InstanceAppLink inventoryItemId={sale.inventoryItemId}>
                      {sale.instanceNumber || "—"}
                    </InstanceAppLink>
                  </td>
                  <td>
                    <SkuLink sku={sale.productSku} />
                  </td>
                  <td>
                    <NameWarehouseLink inventoryItemId={sale.inventoryItemId} sku={sale.productSku}>
                      {sale.productName}
                      {(sale.itemCount ?? 1) > 1 ? ` +${(sale.itemCount ?? 1) - 1}` : ""}
                    </NameWarehouseLink>
                  </td>
                  <td>{sale.customerName ?? "—"}</td>
                  <td>{format(sale.salePriceGrosze)}</td>
                  <td style={{ color: sale.resultGrosze >= 0 ? "#30d158" : "var(--danger)" }}>
                    {format(sale.resultGrosze)}
                  </td>
                  <td>
                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        className="text-[var(--accent)] hover:underline disabled:opacity-50"
                        disabled={saving}
                        onClick={() => void openPreview(sale, kind)}
                      >
                        {t("sales.previewIssue")}
                      </button>
                      {kind === "wz" && !sale.reversedAt ? (
                        <>
                          <button
                            type="button"
                            className="text-[var(--accent)] hover:underline disabled:opacity-50"
                            disabled={saving}
                            onClick={() => void openEdit(sale)}
                          >
                            {t("sales.editTitle")}
                          </button>
                          <button
                            type="button"
                            className="text-[var(--danger)] hover:underline disabled:opacity-50"
                            disabled={saving}
                            onClick={() => void onUndo(sale)}
                          >
                            {t("common.undo")}
                          </button>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {confirmOpen && selected && pendingInput ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setConfirmOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="app-card w-full max-w-md p-5"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h3 className="text-lg font-semibold tracking-tight">{t("sales.confirmTitle")}</h3>
            <p className="app-muted mt-2 text-sm font-medium">{t("sales.pickedItems")}</p>
            <ul className="mt-1 space-y-1 text-sm">
              {[
                {
                  id: selected.id,
                  label: `${selected.instanceNumber} — ${selected.productName}`,
                  sale: pendingInput.salePriceGrosze,
                  purchase: selected.purchasePriceGrosze,
                },
                ...(pendingInput.extraItems ?? []).map((line) => {
                  const item = sellable.find((row) => row.id === line.inventoryItemId);
                  return {
                    id: line.inventoryItemId,
                    label: item
                      ? `${item.instanceNumber} — ${item.productName}`
                      : String(line.inventoryItemId),
                    sale: line.salePriceGrosze,
                    purchase: item?.purchasePriceGrosze ?? 0,
                  };
                }),
              ].map((line) => (
                <li key={line.id}>
                  {line.label}
                  {" · "}
                  {format(line.sale)}
                  {" · "}
                  {t("field.purchase")} {format(line.purchase)}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm">
              {t("field.customer")}: {pendingInput.customer?.name ?? "—"}
            </p>
            <ul className="mt-4 space-y-1 text-sm">
              {(pendingInput.extraItems ?? []).length > 0 ? (
                <li>
                  {t("common.price")}:{" "}
                  {format(
                    pendingInput.salePriceGrosze +
                      (pendingInput.extraItems ?? []).reduce(
                        (sum, line) => sum + line.salePriceGrosze,
                        0,
                      ),
                  )}
                </li>
              ) : null}
              <li>
                {t("field.purchase")}:{" "}
                {format(
                  selected.purchasePriceGrosze +
                    (pendingInput.extraItems ?? []).reduce((sum, line) => {
                      const item = sellable.find((row) => row.id === line.inventoryItemId);
                      return sum + (item?.purchasePriceGrosze ?? 0);
                    }, 0),
                )}
              </li>
              <li>
                {field("field.commission")}: {format(pendingInput.commissionGrosze)}
              </li>
              <li>
                {field("field.shipping")}: {format(pendingInput.shippingCostGrosze)}
              </li>
              <li>
                {field("field.packaging")}: {format(pendingInput.packagingCostGrosze)}
              </li>
              <li>
                {field("field.otherCosts")}: {format(pendingInput.otherCostsGrosze)}
              </li>
            </ul>
            <p
              className="mt-4 text-base font-semibold"
              style={{ color: pendingResult >= 0 ? "#30d158" : "var(--danger)" }}
            >
              {t("common.result")}: {format(pendingResult)}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="app-btn app-btn-secondary"
                onClick={() => setConfirmOpen(false)}
                disabled={saving}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                className="app-btn app-btn-primary"
                onClick={() => void confirmSale()}
                disabled={saving}
              >
                {t("common.confirm")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function matchSaleCode(code: string, items: InventoryItem[]): InventoryItem | null {
  const raw = code.trim();
  const needles = [raw];
  const body = raw.replace(/^lw:/i, "");
  if (body !== raw && body.includes(":")) {
    const [instance, sku] = body.split(":");
    if (instance) needles.push(instance);
    if (sku) needles.push(sku);
  }
  for (const needle of needles) {
    const match = matchMoveQuery(needle, items);
    if (match.status === "one") {
      return items.find((item) => item.id === match.item.id) ?? null;
    }
  }
  return null;
}

function saleDocLabel(issueNumber: string | null | undefined): string {
  if (!issueNumber) return "WZ";
  if (/^(WZ|PR)\b/i.test(issueNumber)) return issueNumber;
  return `WZ ${issueNumber}`;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="app-muted">{label}</span>
      {children}
    </label>
  );
}
