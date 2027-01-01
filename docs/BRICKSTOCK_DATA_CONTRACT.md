# BrickStock — wspólny kontrakt danych

Szkic specyfikacji dla dwóch osobnych projektów:

- BrickStock Desktop — Tauri 2, React, TypeScript, Rust, SQLite;
- BrickStock iOS — SwiftUI, SQLite, osobne repozytorium.

Źródło główne: repozytorium Desktop, plik `docs/BRICKSTOCK_DATA_CONTRACT.md`.  
Repozytorium iOS dostanie kontrolowaną kopię. Ten dokument nie jest migracją i nie zmienia bazy.

Data przeglądu: 2026-12-27.

---

## 0. Jak czytać ten dokument

W każdej dziedzinie są trzy kategorie. Nie wolno ich mieszać.

| Kategoria | Znaczenie |
|---|---|
| **OBECNY STAN** | Fakt z kodu albo z migracji. Osobno: gałąź główna i drzewo lokalne, gdy się różnią. |
| **DOCELOWE ZACHOWANIE** | Uzgodniona zasada obu aplikacji. Nie jest jeszcze decyzją produktową tam, gdzie stoi **DECYZJA**. |
| **PRZYSZŁE FUNKCJE** | Zaplanowane, niezaimplementowane. Nie tworzyć tabel ani pól bez osobnej decyzji. |

Dodatkowe znaczniki:

- **ORIGIN/MAIN** — zatwierdzona gałąź `origin/main`, HEAD `362de07`.
- **DRZEWO LOKALNE** — niezacommitowane pliki na dysku. To nie jest wydanie. Kod aplikacji na dzień przeglądu był równy `origin/main`. Ten plik kontraktu jest późniejszą poprawką opisu.
- **OGRANICZENIE** — obecne zachowanie Desktop jest niedoskonałe albo przypadkowe. Nie utrwalać go jako reguły docelowej. Nie zmieniać go w tym zadaniu.
- **DECYZJA** — właściciel projektu musi rozstrzygnąć. Kontrakt nie wybiera za niego.

Kontrakt zapewnia zgodność **danych i reguł biznesowych**. Nie wymusza identycznej struktury wewnętrznej obu aplikacji.

iOS nie musi od początku mieć fizycznych tabel księgowych.  
iOS nie musi od razu otwierać pliku bazy Desktop.  
Obie aplikacje mają własne SQLite i działają offline.

Żywej bazy użytkownika nie otwierano. Schemat złożono z `src-tauri/migrations/001`–`030` na pustej bazie tymczasowej. Przed jakąkolwiek migracją trzeba porównać kopię prawdziwego `warehouse.sqlite` z tym opisem.

---

## 1. Stan repozytorium Desktop

Sprawdzone 2026-12-27. Nic nie resetowano. Żywej bazy nie otwierano.

| Fakt | Wartość |
|---|---|
| Gałąź | `main`, śledzi `origin/main` |
| HEAD | `362de07adf0a67b51fcbc7978761e0d8ea6aed30` |
| Data commita | 2026-12-27 10:33:24 +0100 |
| Wydanie | 0.1.9 |
| Migracje na dysku | `001`–`030`, ostatnia `030_price_max`. Na `origin/main` nadal `001`–`029`, dopóki 0.1.9 nie wejdzie na `main`. |
| Ostatni numer po pełnej migracji | 30 |
| Profile kolekcji | Na `origin/main`. Są `db/profiles.rs` i `ProfileGate`. |
| BrickAir | Na `origin/main`. Jest `phone.rs`. |
| Sprzedaż wielu sztuk z własną ceną (`extra_items`) | Na `origin/main`. Sprzedaż ma pozycję główną, opcjonalne `extra_items` i opcjonalne gratisy `PROMO`. |
| Inwentaryzacja i status `MISSING` | Na `origin/main`. Migracje `021`–`024`, tabele `stocktakes` / `stocktake_lines` / `stocktake_counts`. |
| `received_free` | Na `origin/main`. Migracja `027`. Patrz §5.4 i §7.5. |
| Rodzaj sprzedaży i wysyłka kupującego | Na `origin/main`. Migracja `028`: `sales.sale_kind`, `sales.shipping_charged_grosze`. Patrz §7.8 i §10. |
| Zdjęcie księgowe sprzedaży | Na `origin/main`: `qty = COUNT(sale_items)`. Nowe zdjęcie kopiuje `sales.shipping_charged_grosze` do `accounting_sales.buyer_shipping_grosze`. Patrz §10. |
| Dokument księgowy sztuki | Na `origin/main`. Migracja `029`: `accounting_docs.inventory_item_id`. |
| Cofnięcie sprzedaży wielosztuk | Na `origin/main`: `from_status` per sztuka. Patrz §8.2. |
| Pierwsza zgodność iOS | Decyzja właściciela 2026-12-27: `origin/main` `362de07`, schemat 29. |

`BRICKSTOCK_IOS_ARCHITECTURE_PLAN.md` opisuje drzewo z dnia pierwszej analizy. Ten kontrakt jest nowszym źródłem zasad danych. Raportu architektury ten przegląd nie poprawia.

---

## 2. Dwie aplikacje

### 2.1 DOCELOWE ZACHOWANIE

1. Desktop i iOS to osobne aplikacje, osobne repozytoria, osobne pliki SQLite.
2. Każda działa bez drugiej.
3. Wspólne są: znaczenie pól, jednostki pieniędzy, statusy, skutki operacji, formaty importu.
4. Wewnętrzne API, UI i układ plików mogą się różnić.
5. Późniejsza synchronizacja dotyczy jednego profilu, nie całego dysku.
6. Lokalne `id` SQLite nigdy nie są identyfikatorem rekordu między urządzeniami.

### 2.2 Czego kontrakt nie wymaga od iOS na starcie

- fizycznych tabel `accounting_*`;
- PIT i eksportu księgowego;
- otwarcia `warehouse.sqlite` z Desktop jako identycznego pliku;
- BrickAir;
- tych samych ekranów co React.

### 2.3 Czego kontrakt wymaga od architektury iOS od początku

- miejsce na późniejszą księgowość i PIT: te same definicje liczb, osobne źródło od raportów magazynowych;
- możliwość późniejszego odczytu kopii albo paczki Desktop bez zgadywania znaczenia pól;
- profile jako osobne bazy;
- zakaz użycia lokalnego `id` w przyszłej synchronizacji.

---

## 3. Zasady wspólne

### 3.1 DOCELOWE ZACHOWANIE

1. Jeden profil = jeden plik SQLite. W wierszach kolekcji nie ma `profile_id`.
2. Pieniądze zapisu i sum to liczby całkowite groszy. Zakaz `Double` / `Float` / `REAL`.
3. Data dokumentu: `YYYY-MM-DD`.
4. Stan magazynu to egzemplarze. Typ `PART` nie tworzy kubełka ilości.
5. Lista życzeń żyje na wierszu produktu.
6. Raport magazynowy, szacunek kolekcji, wynik sprzedaży, księgowość i PIT to osobne liczby.
7. Pola spoza uzgodnionego schematu nie wchodzą po cichu.
8. BrickAir nie jest formatem wymiany danych.

### 3.2 OBECNY STAN — silnik Desktop

SQLite. Desktop otwiera bazę z `PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout = 5000`.

iOS powinien włączyć klucze obce i bezpieczny dziennik. To wymóg integralności, nie wymóg identycznego kodu.

---

## 4. Identyfikatory

### 4.1 OBECNY STAN

Większość tabel ma `id INTEGER PRIMARY KEY AUTOINCREMENT`. Liczba jest unikalna tylko w jednym pliku.

Klucze naturalne, też lokalne dla pliku:

| Klucz | Tabela |
|---|---|
| `sku` | `products`, unikalne `NOCASE` |
| `instance_number` | `inventory_items`, unikalne `NOCASE` |
| `code` | `locations`, unikalne od migracji 20 |
| `issue_number` | `sales`, unikalne gdy nie NULL |
| `name` | `custom_product_types` |

Na `origin/main` nie ma `profile_id` kolekcji w wierszach SQLite ani `device_id`.

`profiles.json` nadaje profilowi UUID v4. Indeks profili leży poza bazą kolekcji.

### 4.2 DOCELOWE ZACHOWANIE

- Lokalne `id` zostają kluczami wewnętrznymi jednego pliku.
- Po sparowaniu ten sam profil ma wspólny `profile_id` UUID. Pliki SQLite pozostają osobne.
- Każde urządzenie ma własny `device_id` UUID, zapisany lokalnie.
- Rekord synchronizowany ma globalny `sync_id` UUID.

### 4.3 PRZYSZŁE FUNKCJE

Kolumny, których nie ma w migracjach 001–030:

| Kolumna | Znaczenie |
|---|---|
| `sync_id` | UUID rekordu między urządzeniami |
| `rev` | licznik zmian |
| `parent_rev` | rewizja źródłowa |
| `updated_by` | `device_id` |
| `deleted_at` | grób; wiersz zostaje |

Do czasu tej migracji wymiana między urządzeniami po samym `id` jest zabroniona.

### 4.4 Numer egzemplarza

**OBECNY STAN.** `crates/domain/src/instance.rs`: format `{SKU}.{sequence}`, bez paddingu. Przykład kodu: `75301.1`. Sekwencja od `1` do `9999`. Następny numer = max sekwencji tego SKU + 1. Stary zapis `75301.001` liczy się jako sekwencja `1`, następny numer to `75301.2`. Porównanie SKU bez względu na wielkość liter. Migracja `025` zdejmuje padding z istniejących numerów. Docelowy padding i limit zostają w **DOCELOWE ZACHOWANIE** / **DECYZJA**, nie w tym fakcie kodu.

**DOCELOWE ZACHOWANIE.** Ta sama lista istniejących numerów daje ten sam następny numer w obu aplikacjach.

Przykład: `75301.001`, `SW0001.002`.

---

## 5. Pieniądze

### 5.1 OBECNY STAN

- Zapis: `INTEGER` groszy, 1/100 waluty zapisu.
- W schemacie 30 kolumny kwot są `INTEGER`. Typu `REAL` w migracjach `001`–`030` nie ma. Źródło: zrzut pustej bazy tymczasowej.
- Waluty Desktop: `PLN`, `EUR`, `USD`, `GBP`, `CZK`.
- Klucze `app_settings`: `currency` (zapis), `display_currency` (podgląd), `fx_enabled`, `fx_interval_min`.
- Zmiana waluty zapisu nie przelicza kwot w tabelach.
- Podgląd: `Math.round(grosze * rate)` w `src/lib/money.ts`. Zapis zostaje w walucie `currency`.
- Limit wejścia UI: `9_999_999_999` groszy.
- Tabela `settings` z migracji 001 nadal istnieje. Bieżący kod waluty czyta `app_settings`. **WERYFIKACJA** na kopii żywej bazy.
- `result_grosze` może być ujemny. Większość innych kwot ma CHECK `>= 0`.

### 5.2 Alokacja dodatkowych kosztów zakupu

**OBECNY STAN.** `allocate_extra_grosze` w `validation/purchase.rs`, kopia UI `allocateExtra`.

- brak pozycji albo `extra <= 0` → zera;
- suma kosztów = 0 → podział równy, reszta po 1 groszu od początku listy;
- inaczej `floor(extra * base / sum)`, reszta do największych części ułamkowych, przy remisie mniejszy indeks;
- suma udziałów = `extra`.

Wektor kontrolny: `[20000, 20000, 5000]` + `1500` → `[667, 667, 166]`.

Zapis przyjęcia (`db/purchases.rs`):

- `purchase_items.unit_cost_grosze` = koszt wpisany;
- `allocated_extra_grosze` na pozycji i na egzemplarzu = udział;
- `inventory_items.purchase_price_grosze` = `unit_cost + share`;
- startowa `market_value_grosze` = `unit_cost`, bez udziału dostawy.

Migracja 004 dodała `allocated_extra_grosze` z DEFAULT 0 i nie zmieniała starych cen zakupu. **OGRANICZENIE:** w jednej bazie mogą być sztuki ze starym kosztem bez udziału i sztuki z kosztem zawierającym udział.

**DOCELOWE ZACHOWANIE.** Obie aplikacje liczą udziały tym samym algorytmem całkowitym.  
Czy `purchase_price_grosze` ma nadal zawierać udział dostawy — **DECYZJA**. Dziś tak jest i od tego zależą wynik sprzedaży oraz suma stanu. Zmiana wymaga uzgodnienia obu aplikacji naraz.

### 5.3 Wynik sprzedaży

**OBECNY STAN.** `realized_result`:

```
cena − purchase_price_grosze − prowizja − wysyłka − pakowanie − inne
```

`sales.rs` nie czyta kolumny `allocated_extra_grosze`. Jeśli koszt sztuki zawiera udział dostawy, wynik już go uwzględnia przez `purchase_price_grosze`.

`sales.shipping_charged_grosze` to opłata kupującego. Nie wchodzi do `realized_result`. Koszt wysyłki sprzedawcy zostaje w `sale_items.shipping_cost_grosze`. Źródło: `sales.rs`; `crates/domain/src/lib.rs`.

**ORIGIN/MAIN i drzewo lokalne:**

- jedna pozycja główna z ceną i kosztami dokumentu;
- `extra_items` dodają kolejne sztuki z własną ceną;
- koszty dodatkowe linii dodatkowej są zapisane jako 0;
- wynik linii dodatkowej = cena − `purchase_price_grosze`;
- koszty dokumentu zostają na pierwszej pozycji (`MIN(sale_items.id)`);
- opcjonalne gratisy z lokalizacji `PROMO`;
- gratis: cena 0, koszty 0, `result_grosze` = 0;
- koszt zakupu gratisu nie obniża wyniku; sztuka schodzi ze stanu.

**OGRANICZENIE.** Koszty prowizji, wysyłki, pakowania i inne nie są rozdzielane na wszystkie sprzedane sztuki. Przy wielu pozycjach suma kosztów dokumentu siedzi na jednej linii. Raport sumuje kolumny kosztów ze wszystkich pozycji, więc przy obecnym zapisie nadal widzi koszty z pierwszej linii. To nie jest uzgodniona reguła docelowa.

Podgląd dokumentu: wynik = suma `result_grosze` pozycji z ceną `> 0` (gratisy pominięte).  
Raport magazynowy: suma `result_grosze` wszystkich pozycji sprzedaży niecofniętej, w tym gratisów z wynikiem 0.

Korekta (`update_sale`) zmienia nagłówek i pierwszą pozycję. Nie podmienia głównego egzemplarza. Dokument `KR n/rok`, ruch `ADJUSTMENT`, `reference_type = sale_edit`.

**DECYZJA.** Jak obie aplikacje mają zapisywać koszty przy sprzedaży wielu egzemplarzy: na dokumencie, na pierwszej linii, czy rozdzielone na linie. Do decyzji iOS nie powinien kopiować ograniczenia „koszty tylko na pierwszej pozycji” jako prawa.

### 5.4 Zakup otrzymany bezpłatnie

**OBECNY STAN.** Źródło: migracja `027`; `inventory.rs`; `receipts.rs`; `reports.rs`.

- kolumna `inventory_items.received_free INTEGER NOT NULL DEFAULT 0 CHECK (received_free IN (0, 1))`;
- `mark_purchase_received_free` ustawia `received_free = 1`, `purchase_price_grosze = 0` na sztukach zakupu oraz `purchase_items.unit_cost_grosze = 0`;
- przyjęcie z flagą `received_free` woła tę funkcję;
- edycja sztuki: gdy `received_free = 1`, `purchase_price_grosze` zapisuje się jako 0;
- suma zakupu stanu w `reports.rs` bierze `purchase_price_grosze` tylko gdy `purchase_price_grosze > 0` albo `received_free = 1`;
- cena 0 bez flagi nie wchodzi do sumy zakupu stanu;
- `crates/domain` `stock_purchase_value` nie zna `received_free` i sumuje każdy koszt sztuki na stanie. Raport Desktop używa `reports.rs`, nie tej funkcji domeny.

### 5.5 DOCELOWE ZACHOWANIE — pieniądze

- zapis i sumy w groszach całkowitych;
- waluta zapisu oddzielona od waluty podglądu;
- wynik sprzedaży liczony od kosztu sztuki i kosztów sprzedaży, bez szacunku rynkowego;
- zaokrąglenie podglądu waluty nie zmienia zapisu.

---

## 6. Daty i czas

### 6.1 OBECNY STAN

| Rodzaj | Format |
|---|---|
| Data biznesowa | `YYYY-MM-DD` |
| Znacznik SQLite | `datetime('now')` bez `Z` i bez strefy |

UI Desktop traktuje znacznik bez strefy jako UTC.

`today_iso()` w `db/mod.rs` liczy datę z sekund Uniksa w UTC, nie z kalendarza lokalnego urządzenia. **OGRANICZENIE** przy dokumentach blisko północy w strefie PL.

`updated_at` służy człowiekowi.

### 6.2 DOCELOWE ZACHOWANIE

Obie aplikacje zapisują daty dokumentów jako `YYYY-MM-DD`.  
Znacznik zdarzenia ma jednoznacznie oznaczać chwilę. Obecny zapis Desktop bez `Z` jest **OGRANICZENIEM**.

**DECYZJA.** Zostawić `datetime('now')` i opisać go jako UTC, czy przejść na ISO-8601 z `Z`. Zmiana formatu rusza obie aplikacje.

Konflikt synchronizacji nie wolno rozstrzygać samym `updated_at`.

---

## 7. Struktura danych — obecny schemat Desktop

Poniżej **OBECNY STAN** migracji 001–030. To opis Desktop. iOS może mieć inny układ fizyczny, o ile zachowa znaczenie pól przy wymianie danych.

Pusta baza tymczasowa po pełnej migracji ma 31 tabel, w tym `schema_migrations`. Kolumn `sync_id` / `rev` / `parent_rev` / `updated_by` / `deleted_at` nie ma.

### 7.1 `schema_migrations`

`version`, `name`, `applied_at`. Tworzy `migrate.rs`, nie plik SQL. Po pełnej migracji ostatni numer to 30. Wiersze: `001_init` … `030_price_max`.

Testy `migrates_memory_db_to_version_1` i `migrates_file_db_and_is_idempotent` w `db/mod.rs` oczekują 30. Test `second_migrate_is_noop` w `migrate.rs` też oczekuje 30.

### 7.2 `products`

Katalog. Jeden wiersz na SKU.

Pola: `sku`, `name`, `product_type`, `series`, `release_year`, `piece_count`, `image_path`, `description`, `notes`, `wanted`, `wanted_price_grosze`, `wanted_qty`, ceny, minima i maksima sprzedaży z 6 miesięcy BrickLink / BrickOwl (`bl_max_price_grosze`, `bo_max_price_grosze`, migracja `030`), znaczniki czasu.

Typy wbudowane: `SET`, `FIGURE`, `BOOK`, `CATALOG`, `PART`, `BOX`, `GEAR`, `INSTRUCTION`.  
Typ własny: `CUSTOM:{nazwa}`.

Walidacja: SKU max 64, nazwa max 200, rok 1932–2100, `wanted_qty` 1–999.

Usunięcie produktu tylko gdy nie ma egzemplarzy.

Brak kolumny priorytetu listy życzeń. **PRZYSZŁE** tylko po decyzji.

### 7.3 `custom_product_types`

`id`, `name` unikalne, `created_at`.

### 7.4 `locations`

Drzewo `parent_id`. `code`, `name`, `notes`, `kind`.

`kind`: `STOCK` albo `PROMO`. Inna wartość walidacji spada do `STOCK`. **OGRANICZENIE:** nieznany rodzaj nie jest błędem, tylko cichym `STOCK`.

`PROMO` = magazyn reklamowy. Gratis sprzedaży tylko ze sztuki w `PROMO`.

### 7.5 `inventory_items`

Jeden wiersz = jedna sztuka.

Kolumny: `id`, `product_id`, `instance_number`, `purchase_price_grosze`, `purchase_date`, `purchase_source`, `condition_label`, `market_value_grosze`, `location_id`, `status`, `notes`, `created_at`, `updated_at`, `allocated_extra_grosze`, `received_free`.

CHECK statusu: `IN_STOCK`, `RESERVED`, `SOLD`, `MISSING`.  
Przy `MISSING` migracja `024` ustawia `instance_number` na NULL.

`received_free`: migracja `027`. CHECK 0/1. Patrz §5.4.

`condition_label` zostaje tekstem. CHECK listy stanów nie ma. UI Desktop na `362de07` składa parę BrickLink: ocena `New` albo `Used` oraz kompletność `Sealed`, `Complete` albo `Incomplete`. Zapis pary: `New · Sealed`. Samodzielne stare etykiety `New`, `Used`, `Sealed`, `Complete`, `Incomplete` UI nadal czyta. Źródło: `src/lib/condition.ts`, `ConditionSelect.tsx`.

Ręczne utworzenie egzemplarza nie tworzy zakupu. Taka sztuka może nie mieć `purchase_items`.

Usunięcie: `SOLD` zabronione; historia sprzedaży albo ruchów zabroniona; inaczej kasowane są zdjęcia, historia cen i wiersz.

### 7.6 Lista życzeń

Flagi na `products`. W raporcie wirtualny magazyn `WANTED_WAREHOUSE_ID = -1`, nie wiersz `locations`.

Czy przyjęcie zdejmuje `wanted` — **WERYFIKACJA**.

### 7.7 `purchases` i `purchase_items`

Dostawca to tekst `vendor`. Brak tabeli dostawców. **OGRANICZENIE**, niekoniecznie wada do natychmiastowej naprawy.

Przyjęcie bez numeru dostaje `PZ n/rok`. Import dostaje własny rodzaj numeru (`CSV`, `XML`).

Ilość N tworzy N egzemplarzy. Max 9999. Jeden egzemplarz ma co najwyżej jedną pozycję zakupu.

Migracja `025` dopisuje na `purchase_items` snapshot `product_sku` i `product_name`.

Edycja metadanych zakupu poprawia datę i źródło sztuk. Nie przelicza kosztów.

### 7.8 `sales` i `sale_items`

Od migracji 13 dokument może mieć wiele pozycji. Ponowna sprzedaż sztuki jest zablokowana, dopóki istnieje pozycja na sprzedaży z `reversed_at IS NULL`.

Pola dokumentu: data, kanał, notatki, klient, `WZ n/rok`, płatność, wysyłka, `reversed_at`, `PR n/rok`, ocena klienta.

Migracja `028` dodaje:

- `sale_kind TEXT NOT NULL DEFAULT 'UNREGISTERED_ACTIVITY' CHECK (sale_kind IN ('UNREGISTERED_ACTIVITY', 'PRIVATE_ASSET'))`;
- `shipping_charged_grosze INTEGER NOT NULL DEFAULT 0 CHECK (shipping_charged_grosze >= 0)`.

Walidacja: tylko `PRIVATE_ASSET` zostaje prywatne; każda inna wartość, też pusta, staje się `UNREGISTERED_ACTIVITY`. `shipping_charged_grosze` < 0 jest błędem. Źródło: `validation/sale.rs`.

`shipping_charged_grosze` to opłata kupującego. Nie jest kosztem kuriera sprzedawcy i nie wchodzi do wyniku magazynowego.

Cofnięcie nie kasuje wiersza.

Klient jest wymagany przy zapisie sprzedaży.

### 7.9 `customers`

`payload` zaszyfrowany AES-256-GCM, prefiks `lw1.`, klucz 32 bajty w `secrets/account.key`.

Pola logiczne: nazwa, nick, firma, telefon, e-mail, adres, NIP, notatki, ban.

Jeśli iOS kiedyś odczyta kopię Desktop, musi znać ten format i klucz. Pusta baza iOS nie musi startować od odczytu tej kopii.

### 7.10 `stock_movements`

CHECK: `PURCHASE`, `SALE`, `LOCATION_CHANGE`, `STATUS_CHANGE`, `ADJUSTMENT`.

W kodzie Rust `STATUS_CHANGE` nie występuje poza definicją CHECK w migracji 001. **OGRANICZENIE / WERYFIKACJA:** typ jest w schemacie, ale przejrzane ścieżki zapisu go nie używają.

`reference_id` to lokalne id.

Desktop pozwala skasować pojedynczy ruch. **DECYZJA:** czy iOS w ogóle to udostępnia.

### 7.11 `price_history`

Zmiana wyceny egzemplarza. Niezerowa wycena startowa też daje wpis.

### 7.12 `inventory_photos`

Blob zdjęcia egzemplarza, limit kodu 8 MB.

### 7.13 Ustawienia

`settings` i `app_settings`. Kod używa `app_settings`.

Hasło resetu (`reset_password`) chroni kasowanie magazynu. Nie otwiera aplikacji.

`seller_profile` to dane na WZ, nie profil kolekcji.

Konta API są szyfrowane tym samym kluczem co klienci.

### 7.14 Liczniki dokumentów

`issue_counters` — WZ.  
`reverse_counters` — PR.  
`doc_counters` — `PZ`, `MM`, `KR` i inne rodzaje z kodu.

**OGRANICZENIE.** Numer jest lokalny dla pliku SQLite. Dwa urządzenia wystawiające WZ nadadzą ten sam numer. Reguła wielourządzeniowa — **DECYZJA** przed synchronizacją.

### 7.15 Księgowość Desktop

Tabele opisane w §10. Są w schemacie Desktop. Nie muszą istnieć w pierwszej bazie iOS.

### 7.16 `price_corrections`

Ślad korekty cen katalogu, nie korekta sprzedaży.

---

## 8. Statusy i ruchy

### 8.1 OBECNY STAN — statusy

| Status | Półka | Sprzedaż | Suma stanu w raporcie |
|---|---|---|---|
| `IN_STOCK` | tak | tak | tak |
| `RESERVED` | tak, wstrzymany | tak | tak |
| `SOLD` | nie | nie | nie |
| `MISSING` | nie | nie | nie |

Ręczna edycja przyjmuje tylko `IN_STOCK` i `RESERVED`. Ręczne `SOLD` jest zabronione. `SOLD` ustawia sprzedaż.

Ręczna zmiana `IN_STOCK` ↔ `RESERVED` przy edycji egzemplarza zapisuje `ADJUSTMENT` z listą zmienionych pól. Osobny `STATUS_CHANGE` nie powstaje.

**OGRANICZENIE.** CHECK przewiduje `STATUS_CHANGE`, a ręczna zmiana statusu idzie przez `ADJUSTMENT`. Historia nie ma jednego typu dla tej samej czynności.

BrickAir na `origin/main` też ustawia `IN_STOCK` / `RESERVED` ruchem `ADJUSTMENT` z notatką `telefon`.

Sprzedanej sztuki Desktop nie przenosi i nie wycenia.

### 8.2 OBECNY STAN — ruchy

| Operacja | Typ ruchu | Skutek |
|---|---|---|
| Przyjęcie / import sztuk | `PURCHASE` | nowy `IN_STOCK` |
| Sprzedaż | `SALE` | `SOLD` |
| Cofnięcie sprzedaży | `ADJUSTMENT`, `sale_undo` | powrót do statusu z ruchu `SALE` |
| Inwentaryzacja: brak | `ADJUSTMENT`, `stocktake` | `MISSING`, numer zdjęty |
| Inwentaryzacja: nadwyżka | nowy egzemplarz | `IN_STOCK`, bez wiersza `purchases` |
| Zmiana lokalizacji | `LOCATION_CHANGE`, dokument `MM` | nowa lokalizacja |
| Edycja egzemplarza | `ADJUSTMENT` | zmienione pola |
| Wycena | `ADJUSTMENT`, `market_value` | nowa wycena + historia cen |
| Korekta sprzedaży | `ADJUSTMENT`, `sale_edit` | zostaje `SOLD` |

**OGRANICZENIE.** Cofnięcie sprzedaży nie zapisuje ruchu `SALE` z przeciwnym znakiem, tylko `ADJUSTMENT`.

**OBECNY STAN.** `undo_sale` czyta `from_status` per `inventory_item_id`. Status `RESERVED` albo `IN_STOCK` wraca; inna wartość daje `IN_STOCK`.

### 8.3 `MISSING`

**OBECNY STAN.** Migracja `021` dodała `MISSING` do CHECK. Zatwierdzona inwentaryzacja ustawia brak na `MISSING`, zdejmuje `instance_number` i zapisuje `ADJUSTMENT`. `MISSING` nie liczy się do stanu i nie jest sprzedażą. Wiersz, zakup i sprzedaż zostają.

**DOCELOWE ZACHOWANIE.**

- nie liczy się do stanu;
- nie jest sprzedażą;
- wiersz, zakup i sprzedaż zostają.

### 8.4 DECYZJA

Czy docelowo ręczna zmiana statusu ma zapisywać `STATUS_CHANGE`, czy zostaje `ADJUSTMENT`. Kontrakt nie ujednolica tego sam.

---

## 9. Finanse

Pięć różnych rzeczy. Nie wolno ich składać w jedną liczbę.

| Liczba | Źródło | To nie jest |
|---|---|---|
| Raport magazynowy | stan, lokalizacje, sprzedaż magazynowa | księgowość, PIT |
| Szacunek kolekcji | wycena sztuk na stanie | zysk, gotówka |
| Wynik zrealizowany | sprzedaż zamknięta po kosztach | szacunek niesprzedanych |
| Księgowość | zdjęcia `accounting_*`, koszty, płatności | raport półki |
| PIT | zestawienie pomocnicze z księgowości | deklaracja podatkowa |

### 9.1 OBECNY STAN — raporty magazynowe Desktop

Źródło: `db/reports.rs`. Definicje poniżej opisują aktualny Desktop. Nie są jeszcze rozszerzone o okres i typ produktu.

| Nazwa | Definicja Desktop |
|---|---|
| Wartość zakupu stanu | suma `purchase_price_grosze` dla `IN_STOCK` + `RESERVED`, tylko gdy cena `> 0` albo `received_free = 1` |
| Szacunek rynkowy stanu | suma wartości `> 0`; źródło `Stored` = `market_value_grosze`; BL/BO = `COALESCE(cena źródła, market_value)` |
| Szacunek kolekcji na pulpicie | szacunek stanu przy źródle `Stored` |
| Różnica szacunku | liczona tylko gdy szacunek `> 0` oraz koszt znany jak wyżej; to nie jest zysk |
| Przychód | `SUM(sale_price_grosze)` pozycji sprzedaży z `reversed_at IS NULL` |
| Koszty sprzedaży | sumy prowizji, wysyłki, pakowania, innych z tych pozycji |
| Wynik sprzedaży | `SUM(result_grosze)` tych pozycji |
| Liczba sprzedaży w raporcie | liczba pozycji `sale_items`, nie dokumentów `sales` |

Cena zakupu 0 bez `received_free = 1` nie wchodzi do sumy zakupu stanu. Wycena `0` albo brak wyceny nie wchodzi do szacunku rynkowego. Brak ceny rynkowej to brak danych, nie 0 zł w znaczeniu „wiadomo, że zero”.

`allocated_extra_grosze` nie jest osobnym składnikiem sum. Udział dostawy, jeśli jest, siedzi w `purchase_price_grosze`.

Filtr lokalizacji bierze bieżące `location_id` sztuki.

Wanted w raporcie to plan: ilość × cena docelowa oraz ilość × cena BL/BO. To nie jest półka. Różnica szacunku Wanted = 0.

Pulpit: liczba produktów, sztuki na stanie, sprzedane, zakup stanu, szacunek, różnica, wynik, ostatnie zakupy i sprzedaże.

Raporty nie czytają `accounting_sales`, `accounting_costs` ani limitu DN.

### 9.2 DOCELOWE ZACHOWANIE

- Szacunek rynkowy nie wchodzi do wyniku zrealizowanego.
- Raport magazynowy zostaje osobnym działem od księgowości.
- Obie aplikacje liczą istniejące liczby Desktop tak samo, dopóki właściciel nie zmieni definicji.
- Nowe filtry: okres, typ produktu, seria czasowa — **PRZYSZŁE**, wymagają wspólnego uzgodnienia zanim obie aplikacje pokażą tę samą nazwę liczby.

### 9.3 Zakaz

Jeden kafelek nie sumuje `sale_items` i `accounting_sales`.

Księgowość może zejść do `sale_items` tylko tam, gdzie Desktop już tak robi przy koszcie towaru w metodzie innej niż `incurred`. To koszt, nie przychód. Przychód księgowy zostaje na `accounting_sales`.

---

## 10. Księgowość i PIT

### 10.1 OBECNY STAN — Desktop

Księgowość Desktop pomaga w działalności nierejestrowanej w PL. Kod PIT ma zastrzeżenie, że to nie jest deklaracja.

Tabele schematu 29:

- `activity_limits` — limit roku; kwartał = `min_wage * multiplier_pct / 100`; seed 2026: 480600 × 225% = 1081350 groszy;
- `accounting_sales` — zdjęcie sprzedaży, `sale_id` UNIQUE; `sale_kind`, `refund_grosze`, `buyer_shipping_grosze`;
- `accounting_purchases` — zdjęcie zakupu;
- `accounting_purchase_dismissed` — zakup ukryty w księdze;
- `accounting_costs` — koszty poza linią sprzedaży; `paid_date`;
- `accounting_docs` — pliki dokumentów; migracja `029` dodaje `inventory_item_id` z `ON DELETE SET NULL`;
- `accounting_audit` — ślad zmian;
- `activity_other_income` — ręczne przychody DN spoza LEGO;
- `tax_year_params` — próg PIT 12/32 i limit VAT roku; seed 2026: PIT 12000000 groszy, VAT 20000000 groszy.

`app_settings.vat_status`: `active`, `review` albo `exempt`. Migracja `028` wstawia `exempt`, gdy klucza nie ma. Inna wartość zapisu jest błędem. Źródło: `accounting.rs` `set_vat_status`.

`on_sale_created` / `updated` / `undone` oraz `on_purchase_created` wołane z zapisu magazynu.

Sumy księgowe okresu czytają `accounting_sales`:

- przychód należny DN: `line_total + buyer_shipping - discount - refund`, po `sale_date`, także niezapłacone; `PRIVATE_ASSET` i anulowane = 0; plus `activity_other_income`;
- przychód podatkowy DN: `cash_received - refund` po dacie wpływu; niezapłacone = 0;
- sprzedaż prywatna przed upływem 6 miesięcy od końca miesiąca nabycia: przychód po `sale_date`, poza limitem DN;
- gotówka: `cash_received_grosze`.

Koszt towaru: metoda `incurred` bierze oznaczone `accounting_purchases` po dacie zapłaty albo zakupu; metoda `on_sale` sumuje `purchase_price_grosze` sztuk ze sprzedaży DN. Koszty operacyjne biorą `COALESCE(paid_date, incurred_date)` i tylko KUP. Koszt kuriera sprzedawcy nie jest opłatą kupującego.

**ORIGIN/MAIN i drzewo lokalne.** Snapshot zakupu: `qty` = liczba pozycji; `line_total` = suma `unit_cost_grosze` + `extra_costs_grosze`; `unit_cost` = zaokrąglona średnia tej sumy. Kolumny `sku` i `set_name` z pierwszej pozycji. Lista księgi i eksport PIT czytają wszystkie SKU dokumentu z `purchase_items`. Migracja `026` dopisuje `extra_costs_grosze` do starych zdjęć.

### 10.2 Zdjęcie sprzedaży wielopozycyjnej

**ORIGIN/MAIN i drzewo lokalne.** Jedna linia księgi na dokument sprzedaży:

- `qty` = `COUNT(sale_items)`;
- `line_total_grosze` = suma `sale_price_grosze`;
- `unit_price_grosze` = zaokrąglona średnia `line_total / qty`;
- kolumny `sku` i `set_name` z pierwszej pozycji;
- lista księgi i eksport PIT pokazują każdy SKU dokumentu z `sale_items`, sztuki zgrupowane po SKU.

Migracja `026` przelicza stare zdjęcia sprzedaży.

**OBECNY STAN.** Formularz sprzedaży ma `sale_kind` i `shipping_charged_grosze`. Zdjęcie kopiuje opłatę kupującego do `buyer_shipping_grosze`. Koszt kuriera sprzedawcy zostaje w `result_grosze`. Stare `shipping_charged_grosze` z migracji `026` nie jest opłatą kupującego.

**OGRANICZENIE.** Migracja `026` wpisała do starych zdjęć sumę `shipping_cost_grosze`. Te wiersze nie są przeliczane same z siebie. Nowe i synchronizowane zdjęcie bierze `sales.shipping_charged_grosze`. Korekta sprzedaży zapisuje `sale_kind` i `shipping_charged_grosze` z formularza.

### 10.3 DOCELOWE ZACHOWANIE

- Księgowość i PIT są w architekturze kontraktu od początku.
- Implementacja iOS nastąpi później.
- Pierwsza baza iOS nie musi zawierać tabel `accounting_*`.
- Gdy iOS dostanie księgowość, użyje tych samych definicji: zdjęcie sprzedaży, zakup księgowy, koszty, dokumenty, audyt, limity, rozdział przychodu należnego / podatkowego / gotówki, eksport zestawień.
- Schemat 28 dodaje rodzaj sprzedaży, wysyłkę kupującego, inne przychody DN, parametry roku i status VAT.
- Schemat 29 dodaje powiązanie dokumentu księgowego ze sztuką: `accounting_docs.inventory_item_id`.
- Pierwsza zgodność magazynu iOS bierze znaczenie pól schematu 29, w tym `received_free`, `sale_kind` i `shipping_charged_grosze`. Ekranów księgowości iOS to nie wymaga.
- Raport magazynowy nie staje się księgą.

### 10.4 PRZYSZŁE FUNKCJE

Pełna księgowość i PIT na iOS. Eksport zestawień. Ewentualna paczka sync danych księgowych — **DECYZJA**, nie część pierwszej synchronizacji kolekcji.

---

## 11. Inwentaryzacja

### 11.0 OBECNY STAN

Na `origin/main` są tabele `stocktakes`, `stocktake_lines`, `stocktake_counts`. Sesja ma status `open`, `approved`, `cancelled`. Linia ma `unchecked`, `found`, `missing`, `surplus`. Otwarta sesja nie zmienia stanu. Zatwierdzenie braku ustawia `MISSING`. Nadwyżka tworzy nowy egzemplarz bez wiersza `purchases`. `unchecked` przy podglądzie nie jest brakiem.

Cel z §11.1 zostaje osobno. Ten fakt kodu nie zamyka decyzji z §11.1.

### 11.1 DOCELOWE ZACHOWANIE

- liczenie egzemplarzy, nie ilości zbiorczych;
- sesja `open`, `approved`, `cancelled`;
- linia `unchecked`, `found`, `missing`, `surplus`;
- `SOLD` poza listą oczekiwaną;
- `unchecked` nie jest brakiem;
- brak tylko po geście użytkownika;
- brak = `MISSING` + `ADJUSTMENT`;
- nie kasować egzemplarza, zakupu, sprzedaży;
- nadwyżka nie tworzy cichego zakupu;
- sesja `open` nie zmienia stanu;
- zatwierdzenie w jednej transakcji;
- przerwanie zostawia `open`; wznowienie wraca do listy;
- druga otwarta sesja na nachodzący zakres jest błędem.

Nadwyżka: nowy egzemplarz `SKU.NNN`, koszt 0 albo wpisany ręcznie, bez wiersza `purchases`.

Tabele `stocktakes` / `stocktake_lines` / `stocktake_counts` już są na Desktop. iOS nie tworzy ich w pierwszej bazie bez osobnej decyzji zakresu.

Kolejność migracji `MISSING` i pól sync — **DECYZJA**.  
Cofnięcie zatwierdzonej sesji — **DECYZJA**.

---

## 12. Zdjęcia i pliki

### 12.1 OBECNY STAN — Desktop

| Rodzaj | Gdzie |
|---|---|
| Zdjęcie egzemplarza | blob `inventory_photos.bytes` |
| Zdjęcie katalogowe SKU | plik; `products.image_path`; katalog `catalog-images` albo `catalog_images_dir` |
| Dokument księgowy | plik `accounting-docs` |
| Import / eksport | plik użytkownika; w bazie ślad zakupu i hash SHA-256 |
| Kopia | SQLite + WAL/SHM + `catalog-images` + `accounting-docs` + sekrety |
| Klucz | `secrets/account.key` |

Kopia bez klucza nie odczyta klientów ani kont API.

### 12.2 DECYZJA — przechowywanie na iOS

Kontrakt nie wybiera formatu iOS.

**Wariant A.** Blob jak Desktop. Łatwiejsza zgodność z obecną bazą. Cięższa baza telefonu.

**Wariant B.** Plik + hash treści. Lżejszy telefon. Trzeba uzgodnić eksport do Desktop.

**Wariant C.** Blob i plik naraz. Ryzyko rozjazdu.

Do decyzji iOS może zacząć od pustej bazy bez kopiowania blobów Desktop.

### 12.3 PRZYSZŁE FUNKCJE

Synchronizacja zdjęć po hashu treści, nie po lokalnym `id`. Ten sam hash nie jedzie drugi raz. Różne hashe przy tym samym egzemplarzu nie są cicho nadpisywane.

### 12.4 Import i eksport — OBECNY STAN Desktop

KlockoRadar CSV, Rebrickable CSV, BrickLink XML, kopia SQLite, eksport PIT.

Tryb `stock` / `wanted` / `both`. Ponowny import: hash pliku.

**DOCELOWE ZACHOWANIE.** iOS obsłuży te same formaty kolekcji przez wybór pliku. Zgodność parsera potwierdzą wspólne pliki wzorcowe. PIT zostaje najpierw na Desktop.

---

## 13. Profile

### 13.1 DOCELOWE ZACHOWANIE

- wiele profili na urządzeniu;
- każdy profil: własna baza SQLite i własny katalog sekretów;
- brak konta internetowego;
- hasło profilu opcjonalne;
- hasło resetu zostaje hasłem kasowania, nie logowania;
- po sparowaniu wspólny `profile_id`, osobne pliki;
- profil `Domyślny` wskazuje istniejącą `warehouse.sqlite` bez kopiowania rekordów.

### 13.2 OBECNY STAN

**ORIGIN/MAIN:**

- `profiles.json` poza bazą kolekcji;
- pierwszy start z istniejącym plikiem tworzy `Domyślny` wskazujący dotychczasową ścieżkę;
- przed zapisem indeksu powstaje kopia bazy;
- nowy profil: osobny plik i osobne `secrets`;
- start pokazuje listę profili;
- hash hasła profilu Argon2, minimum 8 znaków;
- hasło resetu zostaje hasłem kasowania.

### 13.3 iOS

iOS realizuje ten sam model docelowy. Nie importuje automatycznie bazy Desktop.

Tryb listy profili oraz tryb hasła / Face ID — **DOCELOWE** dla iOS. Lista profili jest już stanem Desktop na `origin/main`. Face ID nie jest stanem Desktop.

Face ID wymaga hasła profilu. Profil bez hasła nie jest chroniony biometrią.

Klucze API zostają na urządzeniu.

---

## 14. Synchronizacja — PRZYSZŁE FUNKCJE

Nie implementować teraz. Zasady już ustalone:

1. Osobne bazy na urządzeniach.
2. Wspólny `profile_id` po sparowaniu.
3. Globalne UUID rekordów (`sync_id`).
4. Lokalne `id` SQLite nie służą do synchronizacji.
5. Konflikt nie jest rozstrzygany samym `updated_at`.
6. Porównanie po `rev` i `parent_rev`.
7. Konflikt sprzedaży, zakupów, cen, statusów i ruchów trafia do skrzynki. Zakaz cichego nadpisania.
8. `deleted_at` oznacza grób. Historia sprzedaży zostaje.
9. Zdjęcia po hashu treści.
10. Sekrety API i hasła poza paczką.
11. Sync tylko sparowanego profilu, Wi-Fi, parowanie, kanał szyfrowany.
12. BrickAir nie jest synchronizacją.

BrickAir na `origin/main`: skaner HTTP Desktop, porty 8741–8746, token w URL, bez TLS. To nie jest synchronizacja.

Parser etykiety Desktop, niezależnie od BrickAir:

- QR `LW:{numer}:{SKU}`;
- Code 39 z numeru egzemplarza.

Czy iOS przyjmie ten sam ładunek skanu — **DOCELOWE** dla zgodności magazynu, nie dla sync.

Numeracja WZ na dwóch urządzeniach — **DECYZJA** przed sync.

---

## 15. Dwa repozytoria

| Repo | Rola |
|---|---|
| Desktop | główny `docs/BRICKSTOCK_DATA_CONTRACT.md` |
| iOS | kopia tego pliku |

Trzeciego repozytorium nie tworzyć bez uzgodnienia.

Kontrola kopii, bez numerowania wersji dokumentu:

1. iOS trzyma kopię kontraktu.
2. Obok kopii leży pin z SHA-256 bajtów pliku w chwili kopiowania oraz nazwa źródła `docs/BRICKSTOCK_DATA_CONTRACT.md`.
3. Kontrola liczy SHA-256 kopii i porównuje z pinem.
4. Gdy Desktop jest dostępny lokalnie, pin porównuje się też z plikiem głównym.
5. Rozjazd = błąd zgodności. Nie zgadywać, która strona ma rację.

Zmiana kontraktu: najpierw Desktop, potem świadoma kopia do iOS, potem pin, potem testy zgodności po obu stronach.

Zakaz poprawki tylko w jednym repo.

Ostatnia migracja Desktop (`029`) jest faktem schematu, nie numerem wydania aplikacji.

---

## 16. Testy zgodności

**OBECNY STAN.** Desktop ma katalog `testdata/contract/` i jeden test Rust, który czyta te pliki: `money.json`, `allocate_extra.json`, `instance.json`, `sale_one_item.json`, `sale_gift_promo.json`, `sale_undo.json`. iOS jeszcze tych plików nie czyta.

Pozostałe wiersze tabeli są **PRZYSZŁE**.

| Plik | Identyczny wynik |
|---|---|
| `money.json` | `result_grosze`, overflow |
| `instance.json` | następny `SKU.NNN` |
| `allocate_extra.json` | udziały, suma = extra |
| `parse_scan.json` | numer i SKU |
| `receipt_three_items.json` | koszt sztuki, udział, numery, `PURCHASE` |
| `sale_one_item.json` | sprzedaż jednej sztuki |
| `sale_gift_promo.json` | gratis, wynik 0 |
| `sale_undo.json` | cofnięcie, raport bez tej sprzedaży |
| `dashboard_after_ops.json` | liczby pulpitu z §9 |
| `report_location.json` | sumy lokalizacji, Wanted osobno |
| pliki CSV/XML wzorcowe | liczba sztuk, hash, pominięcia |

Wektor sprzedaży wielu sztuk z własną ceną wolno dodać dopiero po decyzji o `extra_items` i o zapisie kosztów.

Identyczne mają być: grosze, statusy, typy ruchów, numery egzemplarzy, sumy raportu, skutek cofnięcia, zapis `MISSING` po zatwierdzonej inwentaryzacji, odrzucenie sprzedaży `SOLD`, alokacja dostawy.

Lokalne `id` mogą się różnić.

---

## 17. Operacje o zgodnym skutku

Po uzgodnieniu bazy obie aplikacje zapisują tak samo w skutkach danych:

1. przyjęcie N sztuk z dostawą;
2. alokację extra;
3. numer `SKU.NNN`;
4. sprzedaż jednej sztuki;
5. gratis `PROMO`;
6. cofnięcie sprzedaży;
7. zmianę lokalizacji;
8. wycenę;
9. sumy pulpitu i raportu magazynowego;
10. import pliku wzorcowego.

Sprzedaż wielu sztuk z ceną, inwentaryzacja, księgowość iOS i sync — dopiero po decyzjach z §18.

---

## 18. Decyzje otwarte

Zamknięte faktami `362de07` albo decyzją właściciela 2026-12-27:

1. Pierwsza zgodność iOS bierze `origin/main` `362de07`, schemat 29.
2. Profile i BrickAir są na gałęzi głównej.
4. Zdjęcie księgowe `qty` = liczba pozycji jest na gałęzi głównej od migracji `026`.
13. Sprzedaż wielu sztuk jest na gałęzi głównej.

Nadal otwarte:

3. Zapis kosztów przy sprzedaży wielu egzemplarzy.
5. Czy `purchase_price_grosze` nadal zawiera udział dostawy.
6. Format znacznika czasu.
7. Typ ruchu przy ręcznej zmianie statusu.
8. Czy iOS kasuje pojedynczy ruch historii.
9. Format zdjęć na iOS.
10. Numeracja dokumentów na dwóch urządzeniach.
11. Czy księgowość jedzie w pierwszej paczce sync.
12. Kolejność migracji `MISSING` i pól sync.

---

## 19. Zakazy

- lokalne `id` jako klucz sync;
- `Double` w pieniądzach zapisu i sum;
- ciche nadpisanie sprzedaży, zakupu, ceny, statusu, ruchu;
- rozstrzyganie konfliktu samym `updated_at`;
- mieszanie `sale_items` i `accounting_sales` w jednej sumie przychodu;
- zapis `MISSING` poza ścieżką inwentaryzacji bez osobnej decyzji;
- kasowanie egzemplarza przy inwentaryzacji;
- BrickAir jako sync;
- kopiowanie rekordów przy profilu `Domyślny`;
- hasło resetu jako hasło logowania;
- przedstawianie drzewa lokalnego jako wydania;
- utrwalanie kosztów tylko na pierwszej linii jako reguły docelowej;
- traktowanie starego `shipping_charged_grosze` z migracji `026` jako opłaty od kupującego;
- traktowanie ceny zakupu 0 bez `received_free = 1` jako znanego kosztu w sumie stanu;
- przedstawianie schematu 26 albo 27 jako obecnego schematu Desktop.

---

## 20. Źródła

`origin/main` `362de07adf0a67b51fcbc7978761e0d8ea6aed30` z 2026-12-27.

Migracje `001`–`030`, zrzut pustej bazy tymczasowej po pełnej migracji, `migrate.rs`, `reports.rs`, `inventory.rs`, `sales.rs`, `purchases.rs`, `receipts.rs`, `products.rs`, `product_types.rs`, `locations.rs`, `customers.rs`, `secret.rs`, `settings.rs`, `accounting.rs`, `import_csv.rs`, `exchange.rs`, `backup.rs`, `profiles.rs`, `phone.rs`, `stocktake.rs`, walidacje, `crates/domain`, `src/lib/money.ts`, `date.ts`, `condition.ts`, `ItemCodes.tsx`, `testdata/contract/`.
