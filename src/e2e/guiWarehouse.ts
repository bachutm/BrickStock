/** Dev-only. Real clicks in the Tauri window. Gated by VITE_E2E=warehouse. */

const SKU = "E2E75301";
const NAME = "E2E X-Wing";
const SLEEP = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

function setReactValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const desc = Object.getOwnPropertyDescriptor(proto, "value");
  desc?.set?.call(el, value);
  el.dispatchEvent(new InputEvent("input", { bubbles: true, data: value, inputType: "insertText" }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function banner(text: string) {
  let el = document.getElementById("e2e-banner");
  if (!el) {
    el = document.createElement("div");
    el.id = "e2e-banner";
    el.style.cssText =
      "position:fixed;z-index:99999;left:12px;bottom:12px;max-width:42rem;padding:8px 12px;background:#111;color:#ffd400;font:12px/1.4 ui-sans-serif,system-ui;border-radius:8px";
    document.body.appendChild(el);
  }
  el.textContent = text;
  console.info("[e2e]", text);
}

function clickText(selector: string, text: string, root: ParentNode = document) {
  const nodes = [...root.querySelectorAll(selector)];
  const node = nodes.find((n) => (n.textContent ?? "").replace(/\s+/g, " ").trim().includes(text));
  if (!(node instanceof HTMLElement)) {
    throw new Error(`brak ${selector} „${text}”`);
  }
  node.click();
  return node;
}

function inputByLabel(needle: string): HTMLInputElement {
  const labels = [...document.querySelectorAll("label")];
  const label = labels.find((n) => (n.textContent ?? "").includes(needle));
  const input = label?.querySelector("input, textarea, select");
  if (
    !(input instanceof HTMLInputElement) &&
    !(input instanceof HTMLTextAreaElement) &&
    !(input instanceof HTMLSelectElement)
  ) {
    throw new Error(`brak pola „${needle}”`);
  }
  return input as HTMLInputElement;
}

async function waitFor(fn: () => boolean, ms = 20000, step = 150) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (fn()) return;
    await SLEEP(step);
  }
  throw new Error("timeout waitFor");
}

async function openNav(group: string, item: string) {
  const groupBtn = [...document.querySelectorAll("button.app-nav-disclosure")].find(
    (n) => (n.textContent ?? "").includes(group),
  );
  if (groupBtn instanceof HTMLElement && groupBtn.getAttribute("aria-expanded") !== "true") {
    groupBtn.click();
    await SLEEP(200);
  }
  clickText("button.app-nav-btn", item);
  await SLEEP(400);
}

export async function runGuiWarehouseE2e(): Promise<void> {
  if ((window as unknown as { __E2E_STARTED__?: boolean }).__E2E_STARTED__) return;
  (window as unknown as { __E2E_STARTED__: boolean }).__E2E_STARTED__ = true;
  try {
    banner("czekam na UI…");
    await waitFor(
      () =>
        document.querySelector("[data-profile-open]") != null ||
        document.querySelector("button.app-nav-disclosure") != null,
      45000,
    );
    const profileOpen = document.querySelector("[data-profile-open]");
    if (profileOpen instanceof HTMLElement) {
      profileOpen.click();
      await waitFor(() => document.querySelector("button.app-nav-disclosure") != null, 45000);
    }
    await SLEEP(800);

    banner("1–4 Przyjęcie E2E75301 ×3");
    await openNav("Magazyn", "Przyjęcie");
    await waitFor(() => [...document.querySelectorAll("button.app-disclosure")].some((b) => (b.textContent ?? "").includes("Dodaj zestaw")));
    clickText("button.app-disclosure", "Dodaj zestaw");
    await waitFor(() => {
      try {
        inputByLabel("SKU");
        return true;
      } catch {
        return false;
      }
    });
    setReactValue(inputByLabel("SKU"), SKU);
    await SLEEP(200);
    const nameInput = inputByLabel("Nazwa");
    if (!nameInput.readOnly) setReactValue(nameInput, NAME);
    setReactValue(inputByLabel("Ilość"), "3");
    await waitFor(() => {
      try {
        inputByLabel("Cena sztuki 1");
        return true;
      } catch {
        return false;
      }
    });
    setReactValue(inputByLabel("Cena sztuki 1"), "100,00");
    setReactValue(inputByLabel("Cena sztuki 2"), "200,00");
    setReactValue(inputByLabel("Cena sztuki 3"), "300,00");
    const source = [...document.querySelectorAll("label")].find((n) =>
      (n.textContent ?? "").includes("Źródło"),
    );
    const sourceInput = source?.querySelector("input");
    if (sourceInput instanceof HTMLInputElement) setReactValue(sourceInput, "E2E shop");
    clickText("button[type='submit']", "Przyjmij do magazynu");
    await waitFor(() => document.body.innerText.includes(`${SKU}.1`), 20000);

    banner("5 MM .1 → Sprzedaż");
    await openNav("Magazyn", "Magazyny");
    await SLEEP(500);
    const summary = [...document.querySelectorAll("summary")].find((n) =>
      (n.textContent ?? "").includes("Przerzuć między magazynami"),
    );
    if (!(summary instanceof HTMLElement)) throw new Error("brak MM summary");
    const details = summary.parentElement;
    if (details instanceof HTMLDetailsElement && !details.open) summary.click();
    await SLEEP(200);
    const moveForm = summary.parentElement?.querySelector("form");
    if (!(moveForm instanceof HTMLFormElement)) throw new Error("brak formularza MM");
    const target = moveForm.querySelector("select");
    if (!(target instanceof HTMLSelectElement)) throw new Error("brak select magazynu");
    const opt = [...target.options].find((o) => o.textContent?.trim() === "Sprzedaż");
    if (!opt) throw new Error("brak opcji Sprzedaż");
    setReactValue(target, opt.value);
    const lookup = moveForm.querySelector("table input");
    if (!(lookup instanceof HTMLInputElement)) throw new Error("brak lookup MM");
    setReactValue(lookup, `${SKU}.1`);
    await waitFor(
      () =>
        [...moveForm.querySelectorAll("button")].some((b) => (b.textContent ?? "").includes(`${SKU}.1`)) ||
        document.body.innerText.includes("już tam"),
      8000,
    );
    const sugBtn = [...moveForm.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes(`${SKU}.1`),
    );
    sugBtn?.click();
    await SLEEP(200);
    const moveBtn = [...moveForm.querySelectorAll("button[type='submit']")].find((b) =>
      (b.textContent ?? "").includes("Przerzuć"),
    );
    if (!(moveBtn instanceof HTMLButtonElement)) throw new Error("brak Przerzuć");
    if (moveBtn.disabled) throw new Error("Przerzuć disabled");
    moveBtn.click();
    await waitFor(() => document.body.innerText.includes("Przeniesiono"), 15000);

    banner("6–9 Sprzedaż .002");
    await openNav("Sprzedaż", "Sprzedaż");
    await waitFor(() => [...document.querySelectorAll("button.app-disclosure")].some((b) => (b.textContent ?? "").includes("Nowa sprzedaż")));
    clickText("button.app-disclosure", "Nowa sprzedaż");
    await waitFor(() => {
      try {
        inputByLabel("Egzemplarz");
        return true;
      } catch {
        return false;
      }
    });
    const pick = [...document.querySelectorAll("label")].find((n) =>
      (n.textContent ?? "").includes("Egzemplarz"),
    );
    const itemSelect = pick?.querySelector("select");
    if (itemSelect instanceof HTMLSelectElement) {
      await waitFor(
        () => [...itemSelect.options].some((o) => (o.textContent ?? "").includes(`${SKU}.2`)),
        20000,
      );
      const itemOpt = [...itemSelect.options].find((o) => (o.textContent ?? "").includes(`${SKU}.2`));
      if (itemOpt) setReactValue(itemSelect, itemOpt.value);
    }
    const typeahead = pick?.querySelectorAll("input")[0];
    if (typeahead instanceof HTMLInputElement) setReactValue(typeahead, `${SKU}.2`);
    await SLEEP(300);
    setReactValue(inputByLabel("Imię i nazwisko"), "E2E Kupujący");
    setReactValue(inputByLabel("Cena sprzedaży"), "350,00");
    setReactValue(inputByLabel("Prowizja"), "10,00");
    setReactValue(inputByLabel("Koszt wysyłki"), "5,00");
    clickText("button[type='submit']", "Dalej");
    await waitFor(
      () => [...document.querySelectorAll("h3")].some((h) => (h.textContent ?? "").includes("Potwierdź")),
      8000,
    );
    clickText("button.app-btn-primary", "Potwierdź");
    await waitFor(() => document.querySelector(".wz-overlay") != null, 15000);
    const closeWz = document.querySelector(".wz-toolbar button.app-btn-secondary");
    if (closeWz instanceof HTMLElement) closeWz.click();
    await SLEEP(400);

    banner("7 Stan — dwa IN_STOCK");
    await openNav("Magazyn", "Stan");
    await SLEEP(400);
    const search = document.querySelector(".filter-search-input");
    if (!(search instanceof HTMLInputElement)) throw new Error("brak szukaj Stan");
    setReactValue(search, SKU);
    await waitFor(
      () =>
        document.body.innerText.includes(`${SKU}.1`) &&
        document.body.innerText.includes(`${SKU}.3`),
      15000,
    );

    banner("OK GUI 1–9. Czekam na restart (krok 10).");
    (window as unknown as { __E2E_DONE__?: boolean }).__E2E_DONE__ = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    banner(`FAIL: ${msg}`);
    (window as unknown as { __E2E_ERROR__?: string }).__E2E_ERROR__ = msg;
    console.error("[e2e]", err);
  }
}
