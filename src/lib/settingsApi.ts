import { invoke } from "@tauri-apps/api/core";
import { notifyDataChanged } from "./dataEvents";
import { markDownloadAt } from "./downloadStamp";
import { markPricesFetched, type PriceSource } from "./priceFetchStamp";

function markWantedStamp(source: PriceSource) {
  markPricesFetched("wanted", source);
}

function markInventoryStamp(source: PriceSource) {
  markPricesFetched("inventory", source);
}

export type AccountStatus = {
  connected: boolean;
  username: string | null;
  publicUrl?: string | null;
};

export type ConnectedAccountsStatus = {
  bricklink: AccountStatus;
  rebrickable: AccountStatus;
  brickowl: AccountStatus;
  klockoradar: AccountStatus;
};

export type BrickLinkAccount = {
  consumerKey: string;
  consumerSecret: string;
  token: string;
  tokenSecret: string;
  username: string;
};

export type RebrickableAccount = {
  apiKey: string;
  username: string;
  password: string;
};

export type BrickOwlAccount = {
  apiKey: string;
};

export type KlockoradarAccount = {
  email: string;
  publicUrl?: string;
};

export async function hasResetPassword(): Promise<boolean> {
  return invoke<boolean>("has_reset_password");
}

export async function checkResetPassword(password: string): Promise<boolean> {
  return invoke<boolean>("check_reset_password", { password });
}

export type CatalogLookupResult = {
  sku: string;
  name: string;
  productType: string;
  series: string | null;
  releaseYear: number | null;
  pieceCount: number | null;
  source: string;
  rebrickableSku?: string | null;
  imagePath?: string | null;
};

export type SellerProfile = {
  name: string;
  address: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  nip: string;
  phone: string;
  email: string;
};

export const EMPTY_SELLER: SellerProfile = {
  name: "",
  address: "",
  street: "",
  postalCode: "",
  city: "",
  country: "",
  nip: "",
  phone: "",
  email: "",
};

export async function getSellerProfile(): Promise<SellerProfile> {
  return invoke<SellerProfile>("get_seller_profile");
}

export async function setSellerProfile(profile: SellerProfile): Promise<SellerProfile> {
  return invoke<SellerProfile>("set_seller_profile", { profile });
}

export async function fetchCatalogPhotosForSkus(skus: string[]): Promise<number> {
  const n = await invoke<number>("fetch_catalog_photos_for_skus", { skus });
  markDownloadAt("photos");
  return n;
}

export async function fetchImportMinifigSkus(purchaseId?: number | null): Promise<number> {
  const n = await invoke<number>("fetch_import_minifig_skus", {
    purchaseId: purchaseId ?? null,
  });
  markDownloadAt("minifigs");
  return n;
}

export async function lookupCatalogPrice(
  sku: string,
  productType?: string | null,
  conditionLabel?: string | null,
): Promise<number | null> {
  return invoke<number | null>("lookup_catalog_price", {
    sku,
    productType: productType ?? null,
    conditionLabel: conditionLabel ?? null,
  });
}

export type CatalogPriceSource = {
  source: string;
  connected: boolean;
  minGrosze: number | null;
  avgGrosze: number | null;
  maxGrosze: number | null;
  periodMonths: number;
  newOrUsed: string;
};

export type CatalogPriceGuides = {
  sku: string;
  conditionLabel: string;
  sources: CatalogPriceSource[];
};

export async function lookupCatalogPriceGuides(
  sku: string,
  productType?: string | null,
  conditionLabel?: string | null,
): Promise<CatalogPriceGuides> {
  return invoke<CatalogPriceGuides>("lookup_catalog_price_guides", {
    sku,
    productType: productType ?? null,
    conditionLabel: conditionLabel ?? null,
  });
}

export async function lookupCatalogSku(
  sku: string,
  productType?: string | null,
): Promise<CatalogLookupResult> {
  return invoke<CatalogLookupResult>("lookup_catalog_sku", {
    sku,
    productType: productType ?? null,
  });
}

export type SetMinifig = {
  sku: string;
  name: string;
  quantity: number;
  rebrickableSku?: string | null;
};

export async function lookupSetMinifigs(sku: string): Promise<SetMinifig[]> {
  return invoke<SetMinifig[]>("lookup_set_minifigs", { sku });
}

export type SetContentItem = {
  sku: string;
  name: string;
  quantity: number;
  productType: string;
  rebrickableSku?: string | null;
};

export async function lookupSetContents(sku: string): Promise<SetContentItem[]> {
  return invoke<SetContentItem[]>("lookup_set_contents", { sku });
}

export type SetMinifigJob = {
  sku: string;
  quantity: number;
  wanted: boolean;
};

export type MinifigAddResult = {
  setsOk: number;
  setsFailed: number;
  minifigsAdded: number;
  itemsCreated: number;
  wishlistRows: number;
};

export async function addMinifigsFromSets(
  jobs: SetMinifigJob[],
  locationId?: number | null,
  purchaseId?: number | null,
): Promise<MinifigAddResult> {
  return invoke<MinifigAddResult>("add_minifigs_from_sets", {
    jobs,
    locationId: locationId ?? null,
    purchaseId: purchaseId ?? null,
  });
}

export type PriceChangeLine = {
  sku: string;
  name: string;
  source: string;
  beforeGrosze: number | null;
  afterGrosze: number | null;
  beforeMinGrosze: number | null;
  afterMinGrosze: number | null;
};

export type WantedPriceRefresh = {
  updated: number;
  failed: number;
  changes?: PriceChangeLine[];
};

export type PriceCorrectionDoc = {
  id: number;
  docNumber: string;
  createdAt: string;
  linesJson: string;
};

export async function savePriceCorrection(lines: PriceChangeLine[]): Promise<string> {
  return invoke<string>("save_price_correction", { lines });
}

export async function listPriceCorrections(): Promise<PriceCorrectionDoc[]> {
  return invoke<PriceCorrectionDoc[]>("list_price_corrections");
}

export async function refreshWantedPrices(
  used = false,
): Promise<WantedPriceRefresh> {
  const result = await invoke<WantedPriceRefresh>("refresh_wanted_prices", { used });
  markWantedStamp("BrickLink");
  notifyDataChanged();
  return result;
}

export async function refreshWantedPricesBrickowl(
  used = false,
): Promise<WantedPriceRefresh> {
  const result = await invoke<WantedPriceRefresh>("refresh_wanted_prices_brickowl", {
    used,
  });
  markWantedStamp("BrickOwl");
  notifyDataChanged();
  return result;
}

export async function refreshInventoryPrices(
  locationIds?: number[] | null,
): Promise<WantedPriceRefresh> {
  const result = await invoke<WantedPriceRefresh>("refresh_inventory_prices", {
    locationIds: locationIds && locationIds.length > 0 ? locationIds : null,
  });
  markInventoryStamp("BrickLink");
  return result;
}

export async function refreshInventoryPricesBrickowl(
  locationIds?: number[] | null,
): Promise<WantedPriceRefresh> {
  const result = await invoke<WantedPriceRefresh>("refresh_inventory_prices_brickowl", {
    locationIds: locationIds && locationIds.length > 0 ? locationIds : null,
  });
  markInventoryStamp("BrickOwl");
  return result;
}

export async function setResetPassword(
  password: string,
  currentPassword?: string | null,
  hint?: { question: string; answer: string } | null,
): Promise<void> {
  return invoke<void>("set_reset_password", {
    password,
    currentPassword: currentPassword ?? null,
    hintQuestion: hint?.question ?? null,
    hintAnswer: hint?.answer ?? null,
  });
}

export async function getResetHintQuestion(): Promise<string | null> {
  return invoke<string | null>("get_reset_hint_question");
}

export async function saveResetHint(
  password: string | null,
  question: string,
  answer: string,
): Promise<void> {
  return invoke<void>("save_reset_hint", { password, question, answer });
}

export async function checkProfilePassword(password: string): Promise<boolean> {
  return invoke<boolean>("check_profile_password", { password });
}

export async function recoverResetPassword(answer: string, newPassword: string): Promise<void> {
  return invoke<void>("recover_reset_password", { answer, newPassword });
}

export async function issueResetRecoveryCode(currentPassword: string): Promise<string> {
  return invoke<string>("issue_reset_recovery_code", { currentPassword });
}

export async function resetApplication(
  password: string,
  deleteBackups = false,
): Promise<void> {
  return invoke<void>("reset_application", { password, deleteBackups });
}

export type SalesChannels = {
  decided: boolean;
  channels: string[];
  rejected: string[];
};

export const SALES_CHANNEL_PROPOSALS = [
  "Allegro",
  "OLX",
  "ebay",
  "Amazon",
  "BrickLink",
  "BrickOwl",
] as const;

export async function getSalesChannels(): Promise<SalesChannels> {
  return invoke<SalesChannels>("get_sales_channels");
}

export async function setSalesChannels(input: SalesChannels): Promise<SalesChannels> {
  return invoke<SalesChannels>("set_sales_channels", { input });
}

export type PlatformFee = {
  name: string;
  commissionBps: number;
  fixedFeeGrosze: number;
  paymentBps: number;
  shippingGrosze: number;
  packagingGrosze: number;
  otherGrosze: number;
};

export type SellerKind = "private" | "company";

export type PlatformFees = {
  sellerKind: SellerKind;
  fees: PlatformFee[];
  privateFees: PlatformFee[];
  companyFees: PlatformFee[];
};

export async function getPlatformFees(): Promise<PlatformFees> {
  return invoke<PlatformFees>("get_platform_fees");
}

export async function setPlatformFees(input: PlatformFees): Promise<PlatformFees> {
  return invoke<PlatformFees>("set_platform_fees", { input });
}

export function feeAmounts(fee: PlatformFee, saleGrosze: number): {
  commissionGrosze: number;
  paymentGrosze: number;
} {
  const sale = Math.max(0, saleGrosze);
  return {
    commissionGrosze: Math.round((sale * fee.commissionBps) / 10_000) + fee.fixedFeeGrosze,
    paymentGrosze: Math.round((sale * fee.paymentBps) / 10_000),
  };
}

const ALLEGRO_SMART_INPOST = [159, 319, 519, 789, 999] as const;

export function allegroSmartInpostGrosze(saleGrosze: number): number {
  const sale = Math.max(0, saleGrosze);
  if (sale < 3_000) return 0;
  if (sale < 4_500) return 159;
  if (sale < 6_500) return 319;
  if (sale < 10_000) return 519;
  if (sale < 15_000) return 789;
  return 999;
}

export function platformShippingGrosze(fee: PlatformFee, saleGrosze: number): number {
  if (fee.shippingGrosze > 0) return fee.shippingGrosze;
  if (fee.name.toLowerCase() === "allegro") return allegroSmartInpostGrosze(saleGrosze);
  return 0;
}

export function isAllegroSmartShipping(grosze: number): boolean {
  return grosze === 0 || (ALLEGRO_SMART_INPOST as readonly number[]).includes(grosze);
}

export async function getAppCurrency(): Promise<string> {
  return invoke<string>("get_app_currency");
}

export async function setAppCurrency(code: string): Promise<string> {
  return invoke<string>("set_app_currency", { code });
}

export async function getDisplayCurrency(): Promise<string> {
  return invoke<string>("get_display_currency");
}

export async function setDisplayCurrency(code: string): Promise<string> {
  return invoke<string>("set_display_currency", { code });
}

export async function getFxEnabled(): Promise<boolean> {
  return invoke<boolean>("get_fx_enabled");
}

export async function setFxEnabled(enabled: boolean): Promise<boolean> {
  return invoke<boolean>("set_fx_enabled", { enabled });
}

export const FX_INTERVALS = [15, 60, 360, 1440] as const;
export type FxIntervalMin = (typeof FX_INTERVALS)[number];

export function isFxInterval(value: number): value is FxIntervalMin {
  return (FX_INTERVALS as readonly number[]).includes(value);
}

export async function getFxIntervalMin(): Promise<number> {
  return invoke<number>("get_fx_interval_min");
}

export async function setFxIntervalMin(minutes: number): Promise<number> {
  return invoke<number>("set_fx_interval_min", { minutes });
}

export type FxQuote = {
  from: string;
  to: string;
  rate: number;
  date: string;
};

export async function fetchFxQuote(from: string, to: string): Promise<FxQuote> {
  return invoke<FxQuote>("fetch_fx_quote", { from, to });
}

export async function connectedAccountsStatus(): Promise<ConnectedAccountsStatus> {
  return invoke<ConnectedAccountsStatus>("connected_accounts_status");
}

export async function saveBricklinkAccount(account: BrickLinkAccount): Promise<void> {
  return invoke<void>("save_bricklink_account", { account });
}

export async function clearBricklinkAccount(): Promise<void> {
  return invoke<void>("clear_bricklink_account");
}

export async function saveRebrickableAccount(account: RebrickableAccount): Promise<void> {
  return invoke<void>("save_rebrickable_account", { account });
}

export async function clearRebrickableAccount(): Promise<void> {
  return invoke<void>("clear_rebrickable_account");
}

export async function saveBrickowlAccount(account: BrickOwlAccount): Promise<void> {
  return invoke<void>("save_brickowl_account", { account });
}

export async function clearBrickowlAccount(): Promise<void> {
  return invoke<void>("clear_brickowl_account");
}

export async function saveKlockoradarAccount(account: KlockoradarAccount): Promise<void> {
  return invoke<void>("save_klockoradar_account", { account });
}

export async function clearKlockoradarAccount(): Promise<void> {
  return invoke<void>("clear_klockoradar_account");
}

export type ConnectionTestResult = {
  ok: boolean;
  detail: string;
};

export async function testBricklinkConnection(): Promise<ConnectionTestResult> {
  return invoke<ConnectionTestResult>("test_bricklink_connection");
}

export async function testRebrickableConnection(): Promise<ConnectionTestResult> {
  return invoke<ConnectionTestResult>("test_rebrickable_connection");
}

export async function testBrickowlConnection(): Promise<ConnectionTestResult> {
  return invoke<ConnectionTestResult>("test_brickowl_connection");
}
