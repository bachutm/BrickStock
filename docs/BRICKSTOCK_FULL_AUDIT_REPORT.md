# BrickStock — pełny audyt techniczny i ocena gotowości iOS

Data audytu: 2026-12-26.  
Zakres: kod na dysku, `origin/main`, kontrakt `docs/BRICKSTOCK_DATA_CONTRACT.md`, migracje, testy izolowane.  
Kod aplikacji nie był zmieniany. Żywej bazy użytkownika nie otwierano. Migracji nie uruchamiano na pliku produkcyjnym. Commitów nie robiono.

Metoda: ścieżka UI → TypeScript → komenda Tauri → Rust → SQLite. Ekran bez tej ścieżki nie jest uznany za działającą funkcję. Runtime klikany w żywej aplikacji: **NIEZWERYFIKOWANE**.

---

## 1. Executive Summary

BrickStock Desktop 0.1.5 na `origin/main` (`d0d8e2e`) jest działającym magazynem offline: przyjęcia, egzemplarze, sprzedaż, lokalizacje, lista życzeń, wycena, klienci, raporty, historia, księgowość PL, import/eksport, kopie, profile, inwentaryzacja i BrickAir.

Pieniądze zapisu są `INTEGER` groszy. Alokacja dostawy i `realized_result` mają wspólny kod domenowy. Główne operacje magazynowe mają pełną ścieżkę do SQLite i transakcję.

Nie jest to fundament „kopiuj Desktop 1:1 do Swift”. Powody:

1. Kontrakt danych jest nieaktualny. Opisuje `origin/main` `0b19d2a`, migracje 001–020, brak profili i BrickAir. Dziś `origin/main` ma migracje 001–026, profile, inwentaryzację, `MISSING`, `extra_items` i BrickAir.
2. `cargo test -p lego-warehouse --lib`: **111 passed, 4 failed**. TypeScript: 73/73. `tsc --noEmit`: OK. `cargo check`: OK.
3. Cofnięcie sprzedaży wielopozycyjnej przywraca **jeden** `from_status` wszystkim sztukom (`src-tauri/src/db/sales.rs` `undo_sale`, linie 431–463).
4. Snapshot księgowy wpisuje koszt wysyłki sprzedawcy do pola `shipping_charged_grosze`, a przychód należny dodaje to pole jak opłatę od kupującego (`accounting.rs` 512–538, 560, 745–750; `crates/domain/src/accounting.rs` 34–40).
5. Brak wektorów zgodności `testdata/contract/`. Brak projektu iOS. Brak `sync_id`.

Ocena startu iOS: **B. CONDITIONAL GO**. Architekturę i pustą bazę iOS można zaczynać. Kopiowania reguł z nieaktualnego kontraktu i z ograniczeń Desktop robić nie wolno. Funkcje sprzedaży wielosztukowej, księgowości i inwentaryzacji wymagają decyzji i aktualizacji kontraktu.

---

## 2. Stan repozytorium

### 2.1 A. Stan zatwierdzony

| Fakt | Wartość |
|---|---|
| Remote | `https://github.com/bachutm/BrickStock.git` |
| `origin/main` | `d0d8e2e5a9666afdc82a4974c471197a22781fcf` |
| Ostatni commit | `d0d8e2e` — galeria zrzutów README, 2026-12-26 |
| Wersja w plikach | 0.1.5 (`package.json`, `src/lib/appMeta.ts`, `src-tauri/tauri.conf.json`) |
| GitHub Release | `v0.1.5`, published 2026-12-26T07:48:00Z |
| Migracje na `origin/main` | `001`–`026` |
| Profile, BrickAir, stocktake | są na `origin/main` (`src-tauri/src/db/profiles.rs`, `phone.rs`, `stocktake.rs`) |

Commit `870f2b2` wszedł na `main` z profilami, inwentaryzacją, BrickAir i poprawkami księgi. Kontrakt z 2026-12-25 tego nie opisuje.

### 2.2 B. Stan lokalny

| Fakt | Wartość |
|---|---|
| Branch | `main`, śledzi `origin/main` |
| HEAD | `d0d8e2e`, zgodny z `origin/main` (ahead/behind 0/0) |
| Zmiany niezacommitowane w kodzie aplikacji | brak |
| Pliki nieśledzone | `AUDIT_BRICKSTOCK_016.md`, `BRICKSTOCK_016_PROJECT_PLAN.md`, `BRICKSTOCK_IOS_ARCHITECTURE_PLAN.md`, `scripts/checklista.txt` |

Funkcje aplikacji na dysku = funkcje na `origin/main`. Nieśledzone są tylko dokumenty i checklista. Tych plików nie traktowano jako wydania.

`docs/BRICKSTOCK_DATA_CONTRACT.md` jest w repozytorium, ale jego §1 opisuje stary pin `0b19d2a`. To źródło **docelowych** reguł. To nie jest aktualny opis `origin/main`.

### 2.3 Gdzie jest funkcja

| Funkcja | origin/main | tylko lokalnie | oba | nigdzie |
|---|---|---|---|---|
| Magazyn, PZ, WZ, klienci, raporty | tak | | tak | |
| Profile kolekcji | tak | | tak | |
| Inwentaryzacja + `MISSING` | tak | | tak | |
| Sprzedaż `extra_items` | tak | | tak | |
| BrickAir | tak | | tak | |
| `sync_id` / `device_id` | | | | tak |
| Aplikacja iOS | | | | tak |
| Wektory `testdata/contract/` | | | | tak |

---

## 3. Inwentaryzacja funkcjonalności

Nawigacja: `src/App.tsx` `NAV` linie 108–123. Komendy: `src-tauri/src/lib.rs` linie 48+.

| Moduł | UI | Komenda / DB | Ścieżka pełna | Stan |
|---|---|---|---|---|
| Profile | `ProfileGate.tsx` | `commands/profiles.rs`, `db/profiles.rs` | tak | działa w kodzie |
| Pulpit | `App.tsx` `Dashboard` | `dashboard_stats` → `db/reports.rs` 110–139 | tak | działa w kodzie |
| Przyjęcia PZ | `ReceiptPage.tsx` | `create_receipt` → `db/receipts.rs` → `insert_purchase` | tak | działa w kodzie |
| Magazyn | `StockPage.tsx`, `ItemDetailModal.tsx` | `list_inventory`, `update_inventory_item` | tak | działa; brak UI usuwania sztuki |
| Inwentaryzacja | `StocktakePage.tsx` | `commands/stocktake.rs`, `db/stocktake.rs` | tak | działa w kodzie; zapisuje `MISSING` |
| Lokalizacje | `LocationsPage.tsx` | `db/locations.rs` | tak | działa w kodzie |
| Lista życzeń | `WishlistPage.tsx` | `list_wishlist`, `mark_wanted` | tak | działa; tu też CRUD produktu |
| Katalog jako osobna zakładka | brak w `NAV` | `list_products` używane przy PZ | częściowo | API jest, ekranu listy wszystkich SKU nie ma |
| Sprzedaż | `SalesPage.tsx` | `create_sale`, `update_sale`, `undo_sale` | tak | działa; undo wielosztuk ma błąd statusu |
| Wycena | `ValuationPage.tsx` | `update_market_value` | tak | działa w kodzie |
| Klienci | `CustomersPage.tsx` | `db/customers.rs` + AES | tak | działa w kodzie |
| Raporty | `ReportsPage.tsx` | `db/reports.rs` | tak | działa w kodzie |
| Historia | `HistoryPage.tsx` | `list_stock_movements` | tak | działa; kasowanie ruchu jest w API |
| Księgowość / PIT | `AccountingPage.tsx` | `db/accounting.rs` | tak | działa; błąd `shipping_charged` |
| Ustawienia, import, backup | `SettingsPage.tsx` | `settings`, `import_csv`, `exchange`, `backup` | tak | działa w kodzie |
| BrickAir | `PhoneDialog.tsx` | `phone.rs` HTTP 8741–8746 | tak | działa; HTTP bez TLS |
| Aktualizacje | `GithubUpdateDock.tsx` | plugin updater | tak | **NIEZWERYFIKOWANE** runtime |
| Typy własne | `LocationsPage.tsx` | `product_types.rs` | tak | działa w kodzie |

Komendy bez użycia w `src/features`: `create_inventory_item`, `delete_inventory_item`, `list_item_price_history`, `get_product`, `count_products`. Backend istnieje. UI ich nie woła.

---

## 4. Macierz działania modułów

Legenda: TAK = pełna ścieżka w kodzie. CZĘŚĆ = ścieżka jest, z luką. NIE = brak. RUNTIME = nie klikano żywej aplikacji.

| Obszar | Kod | Runtime |
|---|---|---|
| Pulpit: liczby, ostatnie PZ/WZ | TAK `reports.rs` 110–139 | NIEZWERYFIKOWANE |
| Katalog CRUD | CZĘŚĆ: API + Wishlist/PZ, brak zakładki | NIEZWERYFIKOWANE |
| SKU.NNN | TAK `crates/domain/src/instance.rs`; format `SKU.1` … max 9999 | NIEZWERYFIKOWANE |
| Statusy IN_STOCK / RESERVED / SOLD | TAK | NIEZWERYFIKOWANE |
| MISSING | TAK od migracji 021, zapis przy approve stocktake | NIEZWERYFIKOWANE |
| PZ wielolinia + extra | TAK | NIEZWERYFIKOWANE |
| Sprzedaż 1 szt. + PROMO | TAK | NIEZWERYFIKOWANE |
| Sprzedaż wielu sztuk z ceną | TAK `extra_items` | NIEZWERYFIKOWANE |
| Cofnięcie sprzedaży | CZĘŚĆ: jeden status dla wszystkich linii | NIEZWERYFIKOWANE |
| Lokalizacje STOCK/PROMO | TAK | NIEZWERYFIKOWANE |
| Klienci AES | TAK | NIEZWERYFIKOWANE |
| Import KR / RB / BL | TAK w kodzie i testach jednostkowych | NIEZWERYFIKOWANE na żywym pliku |
| Księgowość / PIT | CZĘŚĆ: snapshot wysyłki | NIEZWERYFIKOWANE |
| Reset / kopia | TAK w kodzie | NIEZWERYFIKOWANE; żywej bazy nie ruszano |

Zgodność liczb pulpitu z innymi ekranami w runtime: **NIEZWERYFIKOWANE**.

---

## 5. Audyt React / TypeScript

- `npx tsc --noEmit`: exit 0.
- `any` / `as any` w `src/**/*.{ts,tsx}`: brak trafień.
- Skryptu lint w `package.json` nie ma. Lint: **NIEZWERYFIKOWANE**.
- Pieniądze UI: `src/lib/money.ts`. `parseMoney` wymaga całkowitych groszy. `convertGrosze` używa `Math.round` tylko do podglądu waluty.
- `allocateExtra` (`money.ts` 93–110) powtarza algorytm Rusta. Test `money.test.ts` trzyma wektor `[20000, 20000, 5000] + 1500`.
- `computeRealizedResult` w `src/types/sale.ts` odejmuje bez `checked_sub`. Rust `realized_result` zwraca błąd overflow. Podgląd UI i zapis mogą się rozjechać przy skrajnych kwotach.
- Data „dziś”: `App.tsx` 127 lokalny kalendarz; `SalesPage.tsx` 68 `toISOString()` UTC; Rust `today_iso()` UTC (`db/mod.rs` 51–57).
- Puste stany i błędy: ekrany mają komunikaty. Pełny przegląd każdego formularza w runtime: **NIEZWERYFIKOWANE**.
- `ValuationPage.tsx` 227–228: wycena `<= 0` traktowana jako brak ceny. Suma pulpitu `SUM(market_value_grosze)` wlicza 0 (`reports.rs` 541–546). Kolumna jest `NOT NULL DEFAULT 0` (`024_missing_instance_number.sql` linia 11). Brak ceny i zero nie są rozróżnione w schemacie.

---

## 6. Audyt Rust

Warstwy: `commands` → `services` → `db`. UI nie wykonuje SQL.

Transakcje: `create_sale` i `undo_sale` używają `unchecked_transaction` (`sales.rs` 110, 417). Approve stocktake też commituje jedną transakcję (`stocktake.rs` 428–432).

Walidacja: `validation/purchase.rs`, `sale.rs`, `product.rs`, `inventory.rs`, `location.rs`.

Błąd cofnięcia sprzedaży:

```431:463:src-tauri/src/db/sales.rs
    let previous_status: String = tx
        .query_row(
            "SELECT from_status FROM stock_movements
             WHERE reference_type = 'sale' AND reference_id = ?1 AND movement_type = 'SALE'
             ORDER BY id DESC LIMIT 1",
            ...
    for item_id in item_ids {
        ...
             SET status = ?1 ...
            params![restore_status, item_id],
```

Każda linia zapisuje własny `from_status` (`sales.rs` 197–208, 339, 402). Undo czyta tylko ostatni ruch `SALE` dokumentu. Przy mieszance `IN_STOCK` i `RESERVED` wszystkie sztuki dostają jeden status.

`STATUS_CHANGE` nie występuje w `src-tauri/src`. Zmiana statusu idzie przez `ADJUSTMENT`.

`create_sale` blokuje `SOLD` i aktywną pozycję sprzedaży (`sales.rs` 115–137). Po migracji 013 baza nie ma `UNIQUE(sale_items.inventory_item_id)`.

`delete_stock_movement` kasuje wiersz historii (`reports.rs` 402–403). To psuje ślad ruchu.

Współbieżność: SQLite WAL + `busy_timeout = 5000` (`db/mod.rs` 354–356). BrickAir otwiera tę samą bazę z wątku HTTP. Testu obciążeniowego dwóch writerów nie uruchamiano: **NIEZWERYFIKOWANE**.

---

## 7. Audyt SQLite i migracji

Migrator: `src-tauri/src/db/migrate.rs`. 26 plików, kolejność wymuszona. Test `second_migrate_is_noop` oczekuje wersji 26 (linie 206–213).

| Wersja | Fakt |
|---|---|
| 001 | schemat startowy, pieniądze INTEGER, status bez MISSING |
| 013 | `sale_items` przebudowane bez UNIQUE na egzemplarzu |
| 017 | `product_type` bez CHECK w bazie |
| 020 | `locations.code` UNIQUE |
| 021 | `MISSING`, `stocktakes`, `stocktake_lines` |
| 024 | `instance_number` NULL dla MISSING |
| 025 | snapshot SKU na linii zakupu |
| 026 | przeliczenie `accounting_*` qty i sum |

Luki schematu:

- `settings` z 001 zostaje; kod czyta `app_settings`.
- `locations.kind` bez CHECK.
- `stock_movements.reference_id` bez FK.
- `accounting_purchase_dismissed.purchase_id` bez FK.
- UNIQUE na `instance_number` dopuszcza wiele NULL.
- FK wyłączane przy przebudowie 9, 17, 21, 24 (`migrate.rs` 178).

Zgodność żywej `warehouse.sqlite` ze schematem 26: **NIEZWERYFIKOWANE**. Bazy nie otwierano. mtime żywej bazy przed i po testach: `1798301183`.

Testy w `db/mod.rs` 368–394 nadal oczekują wersji 17. To błąd testu. Migrator i `migrate.rs` są na 26.

---

## 8. Audyt bezpieczeństwa

Fakty:

- Klienci i konta API: AES-256-GCM, prefiks `lw1.`, klucz 32 B w `secrets/account.key` (`secret.rs`). Katalog `0700`, plik `0600`.
- Hasło resetu i hasło profilu: Argon2 (`settings.rs`, `profiles.rs`).
- Tauri capabilities: dialog, updater, process, okno. Brak shell (`capabilities/default.json`).
- CSP ogranicza `connect-src` do znanych API (`tauri.conf.json` 28). `assetProtocol.scope` = `**`.
- SQL: sortowanie po białej liście. `format!` w księgowości składa fragmenty SQL ze stałych, nie z surowego wpisu użytkownika. Pełny przegląd każdego `format!`: zrobiony wyrywkowo, nie linia po linii całego `accounting.rs`.
- Kopia ZIP zawiera `secrets/account.key` (`backup.rs`). Kopia bez klucza nie odczyta klientów.
- BrickAir: `TcpListener::bind(("0.0.0.0", port))` (`phone.rs` 177–188), token w URL `?t=` (`phone.rs` 95), HTTP bez TLS, endpointy `/find`, `/photo`, `/status`, `/sell`. Token 8 bajtów hex (`phone.rs`).

Sekretów, tokenów ani danych klientów w tym raporcie nie ma.

`open_blob` przepuszcza tekst bez prefiksu `lw1.` (`secret.rs` 139–141) jako ścieżkę legacy.

---

## 9. Audyt reguł biznesowych

Źródło docelowe: kontrakt. Źródło faktu: kod na `d0d8e2e`. Kontrakt w §1 jest nieaktualny; reguły §3–§9 nadal są kryterium.

| # | Reguła | Ocena | Dowód |
|---|---|---|---|
| 1 | Kwoty INTEGER groszy | zgodna | migracje; kolumny `*_grosze INTEGER` |
| 2 | Zakaz Double/Float/REAL w zapisie pieniędzy | częściowo zgodna | zapis INTEGER; `f64` przy kursie FX (`external_api.rs`) i `ROUND(1.0 * …)` w średniej snapshotu (`accounting.rs` 532–533, migracja 026) |
| 3 | Numeracja egzemplarzy | częściowo zgodna | kod: `{SKU}.{N}` od 1 do 9999 (`instance.rs` 20–29). Kontrakt §4.4: `NNN` 001–999 |
| 4 | Alokacja extra | zgodna | `allocate_extra_grosze`; ten sam wektor w TS i Rust |
| 5 | Koszt zakupu | zgodna z obecnym Desktop | `purchase_price_grosze = unit_cost + share` (`purchases.rs` 229–245). Czy tak ma zostać: DECYZJA §5.2 |
| 6 | Wynik sprzedaży | zgodna dla 1. linii | `realized_result` w `lego-domain`. Linie `extra_items` mają koszty 0 (`sales.rs` 382–387) |
| 7 | Gratis PROMO | zgodna | `attach_gift_item` wymaga `kind == PROMO`; cena i wynik 0 |
| 8 | Cofanie sprzedaży | częściowo zgodna | dokument zostaje, PR powstaje; status przywracany zbiorczo, nie per sztuka |
| 9 | Raport magazynu ≠ księgowość | zgodna | `reports.rs` nie czyta `accounting_sales` |
| 10 | Szacunek ≠ wynik zrealizowany | zgodna | pulpit osobno `unrealized_spread` i `realized_profit_grosze` (`reports.rs` 115–127) |
| 11 | Statusy IN_STOCK, RESERVED, SOLD | zgodna | CHECK + walidacja sprzedaży |
| 12 | Zakaz MISSING przed migracją | nieaktualna | migracja 021 jest na `origin/main`; approve zapisuje `MISSING` (`stocktake.rs` 396–405, 452–456) |
| 13 | Lokalizacje | zgodna | drzewo, kod, STOCK/PROMO; nieznany kind spada do STOCK |
| 14 | Lista życzeń | częściowo zgodna | flagi na `products`; zdjęcie `wanted` po PZ robi UI, nie Rust |
| 15 | Daty biznesowe YYYY-MM-DD | częściowo zgodna | dokumenty tak; „dziś” liczone trzema zegarami |
| 16 | Transakcje wieloetapowe | zgodna w przejrzanych zapisach PZ/WZ/stocktake | runtime crash w połowie: NIEZWERYFIKOWANE |

Dodatkowo:

- Limit ilości PZ w kodzie: 9999 (`validation/purchase.rs` 92–93). Kontrakt §7.7: 999.
- `wanted_qty` nadal 1–999.
- Inwentaryzacja jest zaimplementowana wbrew §11 kontraktu, który oznacza ją jako PRZYSZŁE. `unchecked` nie jest brakiem w przejrzanym approve: missing tylko przy `found_state == "missing"`. Runtime UI: NIEZWERYFIKOWANE.
- Nadwyżka tworzy egzemplarz bez cichego zakupu (`insert_surplus`). Cena 0 jest dozwolona.

---

## 10. Wyniki testów i kompilacji

Żywa baza: mtime `1798301183` przed i po.

| Komenda | Wynik |
|---|---|
| `npm test` | 26 plików, **73 passed**, 0 failed, 736 ms |
| `npx tsc --noEmit` | exit 0 |
| `cargo test -p lego-domain --offline` | **15 passed** |
| `cargo test -p lego-warehouse --lib --offline` | **111 passed, 4 failed** |
| `cargo check -p lego-warehouse --offline` | OK |
| `npm run build` / `vite build` | nie uruchamiano; zapisuje `dist/` |
| lint | brak skryptu |
| testy e2e UI | brak |

Cztery porażki Rust:

1. `db::tests::migrates_memory_db_to_version_1` — oczekuje 17, dostaje 26 (`db/mod.rs` 370).
2. `db::tests::migrates_file_db_and_is_idempotent` — to samo, linia 390.
3. `validation::product::tests::rejects_blank_sku_and_bad_type` — `MINIFIG` jest przyjmowane jako `CUSTOM:MINIFIG` (`validation/product.rs` 140–144, 188–191). Test oczekuje `InvalidType`.
4. `db::profiles::tests::custom_avatar_file_replaces_previous_file` — dwa zapisy w tej samej milisekundzie dają tę samą ścieżkę (`profiles.rs` 840).

Testów nie naprawiano.

---

## 11. Błędy i problemy P0–P3

P0 w tym audycie: brak potwierdzonego przypadku utraty żywej bazy. Poniższe P1 mogą stać się P0 przy realnym użyciu sprzedaży wielosztukowej albo BrickAir w LAN.

### P1

**P1-1. Undo sprzedaży wielopozycyjnej gubi status per sztuka**  
Lokalizacja: `src-tauri/src/db/sales.rs` `undo_sale` 431–463.  
Dowód: jeden `from_status` z ostatniego ruchu `SALE`.  
Skutek: sztuka `RESERVED` może wrócić jako `IN_STOCK` albo odwrotnie.  
Rekomendacja: czytać `from_status` per `inventory_item_id`.  
Zależność: sprzedaż `extra_items` i gratisy.  
Priorytet: P1.

**P1-2. `shipping_charged_grosze` dostaje koszt wysyłki sprzedawcy**  
Lokalizacja: `accounting.rs` `insert_sale_snapshot` 538, `sync_sale_snapshot` 560; suma należna 745–750; definicja `due_revenue_grosze` w `crates/domain/src/accounting.rs` 34–40.  
Dowód: SQL sumuje `sale_items.shipping_cost_grosze`. Domena dodaje `shipping_charged` jako opłatę od kupującego.  
Skutek: limit DN / przychód należny może być zawyżony o koszt wysyłki.  
Rekomendacja: rozdzielić koszt sprzedawcy i kwotę pobraną od kupującego; nie zgadywać, które pole jest źródłem.  
Priorytet: P1.

**P1-3. Kontrakt danych nie opisuje wydanego Desktop**  
Lokalizacja: `docs/BRICKSTOCK_DATA_CONTRACT.md` §1, pin `0b19d2a`, migracje 001–020.  
Dowód: `origin/main` = `d0d8e2e`, migracje 026, profile, stocktake, BrickAir.  
Skutek: iOS skopiuje nieprawdę, jeśli weźmie kontrakt bez aktualizacji.  
Rekomendacja: najpierw zaktualizować OBECNY STAN kontraktu. Nie zmieniać DECYZJI przy tej aktualizacji.  
Priorytet: P1, blokuje bezpieczny start funkcji iOS.

**P1-4. BrickAir: HTTP, token w URL, bind `0.0.0.0`**  
Lokalizacja: `phone.rs` 95, 177–188.  
Skutek: kto widzi URL w LAN, może czytać i zmieniać magazyn (`/status`, `/sell`).  
Rekomendacja: nie przenosić BrickAir do iOS jako sync; na Desktop ograniczyć bind albo TLS.  
Priorytet: P1.

**P1-5. Cztery czerwone testy Rust**  
Dowód: sekcja 10.  
Skutek: `npm run test:rust` nie przechodzi. Regresja migracji może umknąć.  
Priorytet: P1 dla jakości wydania; nie blokuje pustej architektury iOS.

**P1-6. Brak UNIQUE sprzedaży aktywnej sztuki w bazie**  
Lokalizacja: `013_sale_docs.sql` 11–25; ochrona tylko w `create_sale` 127–137.  
Skutek: drugi writer (BrickAir + UI) może wyścigiem zapisać dwie aktywne sprzedaże. Runtime wyścigu: NIEZWERYFIKOWANE.  
Priorytet: P1.

### P2

**P2-1.** Brak zakładki katalogu; CRUD produktu siedzi w Wish liście.  
**P2-2.** `delete_inventory_item` bez UI.  
**P2-3.** `market_value_grosze NOT NULL DEFAULT 0`; suma pulpitu wlicza 0. UI wyceny traktuje `<= 0` jako brak ceny.  
**P2-4.** Trzy różne „dziś”.  
**P2-5.** Numeracja `SKU.1` / max 9999 vs kontrakt `SKU.001` / 999.  
**P2-6.** Koszty sprzedaży wielosztukowej tylko na pierwszej linii. Kontrakt oznacza to jako OGRANICZENIE i DECYZJĘ.  
**P2-7.** `delete_stock_movement` kasuje historię.  
**P2-8.** Brak `testdata/contract/`.  
**P2-9.** Snapshot sprzedaży liczy gratisy w `qty` (`COUNT(*) FROM sale_items`).  
**P2-10.** Test avatara zależny od milisekundy.  
**P2-11.** README mówi „Linux only”; jest workflow Windows `workflow_dispatch`. Runtime Windows: NIEZWERYFIKOWANE.

### P3

**P3-1.** Martwy typ ruchu `STATUS_CHANGE`.  
**P3-2.** Tabela `settings` obok `app_settings`.  
**P3-3.** Komendy API bez UI.  
**P3-4.** Duplikat `today_iso` w `phone.rs`.  
**P3-5.** `CUSTOM:MINIFIG` przechodzi walidację; stary test tego nie uznaje.

---

## 12. Zgodność z kontraktem danych

Kontrakt jest nadrzędny dla reguł docelowych. Kod jest nadrzędny dla faktu implementacji.

Zgodne z celem kontraktu: osobne SQLite, grosze całkowite, egzemplarz jako stan, gratis PROMO, rozdział raportu i księgi, zakaz `sync_id` przez lokalne `id` (pól sync nadal nie ma).

Niezgodne albo nieaktualne względem tekstu kontraktu:

- §1 stan repozytorium.
- §4.4 format numeru 001–999.
- §7.7 max 999 sztuk na linii.
- §8.3 `MISSING` jako przyszłość.
- §11 inwentaryzacja jako przyszłość.
- §13.2 profile jako drzewo lokalne.

OGRANICZENIA kontraktu potwierdzone w kodzie: koszty na pierwszej linii, `datetime('now')` bez `Z`, cichy `STOCK` dla nieznanego `kind`, undo sprzedaży przez `ADJUSTMENT`.

DECYZJI nie rozstrzygano.

---

## 13. Otwarte decyzje

Źródło: kontrakt §18 oraz DECYZJE w §5, §6, §8, §12, §14. Żadnej nie podjęto.

| # | Dotyczy | Warianty | Desktop | iOS | Blokuje start architektury iOS | Można odłożyć |
|---|---|---|---|---|---|---|
| 1 | Czy iOS bierze stary `0b19d2a`, czy obecny `main` | stary pin / obecny main / poczekać na kontrakt | aktualizacja kontraktu | wybór zakresu MVP | tak, przed kopiowaniem reguł | nie |
| 2 | Profile i BrickAir na main | już są na main; decyzja stała się opisem faktu | opis w kontrakcie | profile tak; BrickAir nie jako sync | profile: tak dla modelu plików | BrickAir: tak |
| 3 | Koszty sprzedaży wielu sztuk | dokument / pierwsza linia / podział | zmiana `sale_items` | nie kopiować pierwszej linii jako prawa | nie dla pustej bazy | tak, przed funkcją sprzedaży wielosztuk |
| 4 | Snapshot księgowy wielopozycyjny | qty=1 / qty=COUNT | już COUNT na main | księgowość iOS później | nie | tak |
| 5 | Czy `purchase_price_grosze` zawiera dostawę | tak jak dziś / osobno | rusza wynik i sumy | ta sama reguła | tak, zanim iOS zapisze pierwszy koszt | nie przed implementacją PZ |
| 6 | Format znacznika czasu | `datetime('now')` jako UTC / ISO z `Z` | migracja albo opis | ten sam format | nie | tak, przed sync |
| 7 | Ruch przy ręcznej zmianie statusu | `STATUS_CHANGE` / `ADJUSTMENT` | historia | ta sama historia | nie | tak |
| 8 | Czy iOS kasuje pojedynczy ruch | tak / nie | bez zmian | UI historii | nie | tak |
| 9 | Zdjęcia na iOS | blob / plik+hash / oba | eksport | model plików | tak dla schematu zdjęć | można zacząć bez zdjęć |
| 10 | Numeracja WZ na dwóch urządzeniach | lokalna / z device | sync | sync | nie | tak, przed sync |
| 11 | Księgowość w pierwszej paczce sync | tak / nie | format paczki | zakres sync | nie | tak |
| 12 | Kolejność migracji MISSING i sync | MISSING już jest na Desktop | opis | iOS może mieć MISSING od razu albo później | nie dla pustej bazy | tak |
| 13 | Czy `extra_items` ma być w zakresie iOS | tak / tylko 1 szt. jak stary main | już jest na main | zakres MVP sprzedaży | nie dla szkieletu | tak, przed ekranem sprzedaży |

Decyzje konieczne przed implementacją konkretnej funkcji, nie przed pustym szkieletem: 3, 5, 9, 13.  
Decyzja konieczna przed kopiowaniem reguł: 1, przez aktualizację kontraktu.  
Do odłożenia przed sync: 6, 10, 11.

---

## 14. Ocena gotowości do iOS

### A. Logika do przeniesienia

Da się przenieść z Rusta/`lego-domain`, po spisaniu aktualnego zachowania:

- grosze i `realized_result`
- `allocate_extra_grosze`
- `next_instance_number` (najpierw uzgodnić 999 vs 9999 i padding)
- PZ, jedna sprzedaż, gratis PROMO, undo jednej sztuki
- statusy i ruchy
- sumy raportu magazynowego

Nie przenosić w ciemno: undo wielosztuk, koszty extra_items, snapshot `shipping_charged`, `MISSING`/inwentaryzacja bez aktualnego kontraktu, BrickAir.

### B. Architektura danych

- Lokalne `id`: tylko wewnątrz pliku.
- `profile_id`: UUID w `profiles.json`, nie w wierszach kolekcji.
- `device_id`, `sync_id`: brak.
- Profile: osobny plik SQLite i sekrety. To dobry wzorzec dla iOS.
- Zdjęcia Desktop: blob egzemplarza, plik katalogu.
- Szyfrowanie klientów: iOS nie musi czytać kopii Desktop na starcie. Jeśli kiedyś przeczyta, potrzebuje `lw1.` i `account.key`.

### C. Propozycja struktury SwiftUI (bez kodu)

```
BrickStockiOS/
  App/                 start, ProfileGate
  Domain/              Money, InstanceNumber, SaleResult, AllocateExtra
  Data/                SQLite per profile, migracje iOS
  Features/            Dashboard, Stock, Receipt, Sale, Wishlist, Settings
  Import/              CSV/XML później, wspólne pliki wzorcowe
  Security/            klucz lokalny, opcjonalne hasło profilu / Face ID
  Sync/                puste miejsce; bez BrickAir
```

Zasady: jeden profil = jeden plik; offline; księgowość jako osobny moduł później; paczka Desktop czytana po polach kontraktu, nie po lokalnym `id`.

### D. Czego Desktop musi dostarczyć, żeby iOS nie zgadywał

1. Aktualny OBECNY STAN w kontrakcie (`d0d8e2e`, schemat 26).
2. Decyzje 1, 5 i format numeru egzemplarza.
3. Poprawka albo jawny opis undo wielosztuk i `shipping_charged`.
4. Wektory `testdata/contract/` dla groszy, numeru, extra, PZ, sprzedaży 1 szt., PROMO, undo.
5. Lista OGRANICZEŃ, których iOS nie kopiuje.

---

## 15. Rekomendowana kolejność dalszych prac

1. Zaktualizować OBECNY STAN kontraktu. Nie ruszać DECYZJI.
2. Właściciel rozstrzyga decyzje 1, 5 i numerację egzemplarza.
3. Naprawić P1-1 undo i P1-2 `shipping_charged` albo świadomie opisać je jako zakaz kopiowania.
4. Przywrócić zielone `cargo test --lib`.
5. Dodać `testdata/contract/` dla operacji z kontraktu §17.
6. Dopiero potem szkielet repozytorium iOS i pusta baza profilu.
7. Funkcje iOS w kolejności: profil + SQLite, katalog/stan, PZ, sprzedaż 1 szt., wishlist, import. Sprzedaż wielosztuk, inwentaryzacja, księgowość, sync — po decyzjach.

---

## 16. Czego nie zweryfikowano

- Żywa `warehouse.sqlite` i jej rzeczywisty `schema_migrations`.
- Klikanie UI Desktop po ścieżkach z sekcji 6.
- Import prawdziwych plików użytkownika.
- Przywracanie kopii na żywych danych.
- Działanie aktualizatora GitHub w zainstalowanej AppImage.
- Build AppImage i instalator Windows.
- Zachowanie BrickAir na prawdziwym telefonie.
- Wyścig UI + BrickAir na jednej bazie.
- `npm run build` (zapis `dist/`).
- Lint JS (brak skryptu).
- Pełny odczyt każdej linii `accounting.rs` i `SettingsPage.tsx`.
- Zgodność wydania GitHub `v0.1.5` bajt w bajt z `d0d8e2e` (release był wcześniej tego dnia; galeria README weszła później).
- macOS / iOS toolchain na tej maszynie.

---

## 17. GO / NO-GO

### Czy możemy rozpocząć BrickStock iOS?

**B. CONDITIONAL GO**

Można zaczynać architekturę i fundamenty: osobne repozytorium, SwiftUI, SQLite per profil, warstwa Domain z groszami. Nie można zaczynać implementacji funkcji magazynowych przez kopiowanie Desktop albo starego kontraktu.

Uzasadnienie:

- Desktop ma realne, prześledzone ścieżki głównych modułów i sensowny rdzeń reguł pieniężnych.
- Kontrakt, który iOS ma dostać jako kopię, opisuje inne wydanie niż `origin/main`.
- Są błędy integralności i księgowości (undo, `shipping_charged`) oraz czerwone testy Rust.
- Otwarte DECYZJE kontraktu nie są rozstrzygnięte. Ten audyt ich nie zamyka.
- Brak wektorów zgodności. Bez nich iOS będzie zgadywał.

A byłoby fałszywe. C byłoby za mocne: nie trzeba przebudowywać całego Desktop przed pustym szkieletem iOS.

### 1. CO MUSIMY ZROBIĆ PRZED iOS

Przed implementacją funkcji, niekoniecznie przed pustym repo:

1. Zaktualizować OBECNY STAN kontraktu do `d0d8e2e` / schemat 26.
2. Rozstrzygnąć decyzję zakresu (stary pin vs obecny main) i regułę kosztu zakupu z dostawą.
3. Ustalić format numeru egzemplarza.
4. Spisać, że undo wielosztuk i `shipping_charged` nie są regułą docelową, dopóki Desktop ich nie poprawi.
5. Dodać minimalne wektory zgodności dla pieniędzy, numeru, extra, PZ i sprzedaży jednej sztuki.

### 2. CO MOŻEMY ROBIĆ RÓWNOLEGLE Z iOS

1. Szkielet SwiftUI, profile, pusta SQLite, offline.
2. Port `lego-domain`: grosze, numer, alokacja, `realized_result`.
3. Naprawy P1 Desktop: undo, snapshot wysyłki, testy.
4. Import parserów później, na wspólnych plikach wzorcowych.
5. Ekrany iOS bez księgowości i bez sync.

### 3. CO MOŻEMY ZOSTAWIĆ NA PÓŹNIEJ

1. Księgowość i PIT na iOS.
2. Sync, `sync_id`, numeracja WZ między urządzeniami.
3. BrickAir na iOS.
4. Kasowanie ruchów, `STATUS_CHANGE`, kosmetyka katalogu.
5. Face ID, o ile profil iOS na starcie może być bez hasła — zgodnie z kontraktem profil bez hasła nie jest chroniony biometrią.

### Plan etapów

1. Kontrakt: OBECNY STAN = `main` `d0d8e2e`.  
2. Decyzje właściciela: zakres iOS, koszt z dostawą, numer egzemplarza.  
3. Desktop P1: undo per sztuka, `shipping_charged`, zielone testy.  
4. Wektory `testdata/contract/`.  
5. Repo iOS: szkielet, profil, SQLite, Domain.  
6. iOS: stan, PZ, sprzedaż jednej sztuki, wishlist.  
7. Import CSV/XML.  
8. Sprzedaż wielosztuk po decyzji o kosztach.  
9. Inwentaryzacja.  
10. Księgowość.  
11. Sync.

Koniec raportu. Poprawek kodu nie wprowadzano.
