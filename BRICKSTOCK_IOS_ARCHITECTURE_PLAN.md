# BrickStock Mobile — projekt architektury iOS

Dokument analityczny. Kod, migracje, zależności, wersje i schemat bazy nie były zmieniane. Projekt Xcode nie powstał. Pliki Swift nie powstały.

Podstawa: drzewo robocze repozytorium `/home/bachutm/Pulpit/lego-warehouse` na 2026-12-25, w tym niezacommitowane zmiany profili, sprzedaży i pieniędzy. Wersja w `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` i `src/lib/appMeta.ts` to **0.1.4**.

Gdzie fakt nie da się potwierdzić w tym środowisku, stoi znacznik **WYMAGA WERYFIKACJI**.

---

## 1. Analiza istniejącego Desktop

### 1.1 Stos i granice

BrickStock Desktop to aplikacja Tauri 2 + React 19 + TypeScript + Rust + SQLite.

| Warstwa | Ścieżka | Rola |
|---|---|---|
| UI | `src/` | Widoki, i18n pl/en/de, `invoke` |
| Powłoka | `src-tauri/src/lib.rs` | Okno, pluginy, start katalogów |
| Komendy | `src-tauri/src/commands/` | Wejście Tauri |
| Usługi | `src-tauri/src/services/` | Transakcje |
| Baza | `src-tauri/src/db/` + `migrations/001`–`020` | SQLite przez `rusqlite` |
| Reguły | `crates/domain` | Grosze, numer egzemplarza, limity DN |
| Skaner LAN | `src-tauri/src/phone.rs` | BrickAir, HTTP |

Identyfikator: `pl.local.legowarehouse`. Nazwa: BrickStock. UI nie wykonuje SQL. Każdy widok ma klienta `src/lib/*Api.ts`.

`#[cfg_attr(mobile, tauri::mobile_entry_point)]` w `lib.rs` nic nie uruchamia. W repozytorium nie ma projektu Xcode, plików `.swift` ani targetu iOS.

Nawigacja Desktop (`src/App.tsx` `NAV`): pulpit, przyjęcia, magazyn, lokalizacje, lista życzeń, sprzedaż, wycena, klienci, raporty, historia, księgowość, ustawienia, profil linków do serwisów.

### 1.2 Środowisko tej analizy

Sprawdzone 2026-12-25 na maszynie roboczej:

| Narzędzie | Wynik |
|---|---|
| System | Linux Nobara 44, `7.3.8-201.nobara.fc44.x86_64` |
| `sw_vers` | niedostępne |
| `xcodebuild` | niedostępne |
| `swift` | niedostępne |
| iOS SDK | niedostępne |
| `/Applications/Xcode.app` | brak |

Na tej maszynie nie da się zbudować, podpisać ani przetestować aplikacji iOS. Implementacja iOS wymaga Maca z Xcode.

Wymagania Apple odczytane z [Upcoming Requirements](https://developer.apple.com/support/upcoming-requirements/) w dniu analizy:

- od 2026-04-28 upload do App Store Connect wymaga Xcode 26+ i SDK iOS 26;
- od 2026-09-09 aplikacja musi targetować iOS 13 lub nowszy.

**WYMAGA WERYFIKACJI** przed publikacją: aktualny zakres deployment target w tabeli Xcode, konto Apple Developer, status DSA trader w UE, privacy nutrition labels, `PrivacyInfo.xcprivacy`.

### 1.3 Profile — stan drzewa roboczego

Profile są już w niezacommitowanym kodzie Desktop. `AUDIT_BRICKSTOCK_016.md` opisuje stan sprzed tych plików i w tym punkcie jest nieaktualny.

Fakty z kodu:

- `src-tauri/src/lib.rs`: baza otwiera się po wyborze profilu. Start zarządza `Database::closed()` i `ProfileRuntime`.
- `src/App.tsx`: bez otwartego profilu renderuje `ProfileGate`.
- `src-tauri/src/db/profiles.rs`: indeks `profiles.json` poza bazą kolekcji. Pierwszy start tworzy profil `Domyślny` wskazujący dotychczasowy `warehouse.sqlite`. Rekordy kolekcji nie są kopiowane. Przed zapisem indeksu powstaje kopia bazy `before-profiles-{stamp}`.
- Nowy profil: `data_dir/profiles/{uuid}/warehouse.sqlite`, osobny `secrets/`, osobny `backups/`.
- `profile.id` to UUID v4.
- Hasło profilu: Argon2, minimum 8 znaków, hash w `profiles.json`. Opcjonalne.
- Hasło resetu (`reset_password` w `db/settings.rs`) zostaje hasłem kasowania magazynu.

**WYMAGA WERYFIKACJI:** czy te pliki są już na `origin/main`, czy tylko w lokalnym drzewie. Ta analiza czyta pliki na dysku.

### 1.4 Model danych — schemat po migracjach 001–020

Migrator: `src-tauri/src/db/migrate.rs`. Ostatnia wersja: **20** (`020_location_code.sql`). Test `second_migrate_is_noop` oczekuje 20. Test `migrates_memory_db_to_version_1` w `db/mod.rs` nadal oczekuje 17 — to niespójność testu, nie schematu. **WYMAGA WERYFIKACJI** przy następnym `cargo test`.

Pieniądze: `INTEGER` grosze. Brak `FLOAT`/`REAL` w finansach.

Daty dokumentów: tekst `YYYY-MM-DD`. Znaczniki `created_at` / `updated_at`: `datetime('now')` SQLite, bez strefy w kolumnie. UI (`src/lib/date.ts`) traktuje taki znacznik jako UTC i pokazuje czas lokalny.

Połączenie: `PRAGMA foreign_keys = ON`, `journal_mode = WAL`, `busy_timeout = 5000`.

#### Tabele kolekcji i magazynu

**`products`** — katalog. Jeden wiersz na SKU.

| Kolumna | Znaczenie |
|---|---|
| `id` | lokalny `INTEGER PRIMARY KEY` |
| `sku` | unikalne, `NOCASE`, max 64 znaki w walidacji |
| `name` | max 200 znaków |
| `product_type` | od `017` bez CHECK; walidacja w Rust |
| `series` | wolny tekst, nie słownik |
| `release_year` | 1932–2100 |
| `piece_count` | liczba elementów |
| `image_path` | ścieżka pliku obrazu SKU, nie blob |
| `description`, `notes` | tekst |
| `wanted`, `wanted_price_grosze`, `wanted_qty` | lista życzeń na tym samym wierszu |
| `bl_price_grosze`, `bl_price_fetched_at`, `bl_min_price_grosze` | BrickLink |
| `bo_price_grosze`, `bo_price_fetched_at`, `bo_min_price_grosze` | BrickOwl |

Typy wbudowane (`db/product_types.rs`): `SET`, `FIGURE`, `BOOK`, `CATALOG`, `PART`, `BOX`, `GEAR`, `INSTRUCTION`. Typ własny: `CUSTOM:{nazwa}` plus wiersz w `custom_product_types`.

Nie ma osobnej tabeli kategorii. Nie ma kolumny priorytetu listy życzeń.

**`locations`** — drzewo (`parent_id`). `kind`: walidacja przyjmuje `STOCK` albo `PROMO` (`validation/location.rs`). `code` unikalny od `020`. Etykieta UI: `{code} · {name}`.

**`inventory_items`** — egzemplarz, nie ilość zbiorcza.

| Kolumna | Znaczenie |
|---|---|
| `instance_number` | unikalne, format `SKU.NNN` z `crates/domain` |
| `purchase_price_grosze` | koszt sztuki |
| `allocated_extra_grosze` | udział kosztów dodatkowych przyjęcia (`004`) |
| `purchase_date`, `purchase_source`, `condition_label` | metadane |
| `market_value_grosze` | zapisana wycena |
| `location_id` | magazyn, `ON DELETE SET NULL` |
| `status` | CHECK: `IN_STOCK`, `RESERVED`, `SOLD` |
| `notes` | tekst |

Statusu `MISSING` nie ma. SQLite nie zmienia CHECK przez `ALTER`. Dodanie `MISSING` wymaga przebudowy tabeli, tak jak `009` i `017` przebudowywały `products`.

**`inventory_photos`** — blob zdjęcia egzemplarza, max 8 MB w kodzie (`MAX_PHOTO_BYTES`). `ON DELETE CASCADE` od egzemplarza.

Obrazy katalogu SKU leżą w katalogu plików (`catalog-images` obok bazy albo ścieżka z ustawień). Nie są w SQLite.

#### Zakupy i sprzedaż

**`purchases`**: dostawca jako tekst `vendor`, data, numer zamówienia, `extra_costs_grosze`, notatki. Brak tabeli dostawców.

**`purchase_items`**: jeden egzemplarz ma co najwyżej jedną pozycję zakupu (`UNIQUE inventory_item_id`). `unit_cost_grosze` + `allocated_extra_grosze`.

Przyjęcie z ilością N (`db/receipts.rs`) tworzy N egzemplarzy z kolejnymi numerami. Ilość max 999. To dotyczy także `PART`.

**`sales`**: data, kanał, notatki, `customer_id`, `issue_number` (WZ), `payment_method`, `shipping_method`, `reversed_at`, `reverse_number`, `customer_rating`.

**`sale_items`**: od `013` jeden dokument może mieć wiele egzemplarzy. Unikalność egzemplarza na pozycji została zdjęta. Pola: cena, prowizja, wysyłka, pakowanie, inne, `result_grosze`.

Wynik linii (`db/sales.rs` + `lego_domain::realized_result`):

```
cena − purchase_price_grosze − prowizja − wysyłka − pakowanie − inne
```

`allocated_extra_grosze` **nie wchodzi** do wyniku sprzedaży. `sales.rs` nie czyta tej kolumny.

Gratis: egzemplarz z lokalizacji `kind = PROMO`, cena 0, osobna pozycja `sale_items`.

Korekta: `update_sale`. Cofnięcie: `undo_sale` ustawia `reversed_at` i `reverse_number`, przywraca status z ruchu `SALE`. Wiersze sprzedaży zostają.

Numer WZ: `WZ {n}/{rok}` z `issue_counters`. Korekta dokumentu: `reverse_counters` / `doc_counters`. Inne dokumenty: `PZ`, `MM`, `KR` przez `allocate_doc_number`.

**`customers`**: jeden zaszyfrowany `payload` AES-256-GCM (`db/secret.rs`, prefiks `lw1.`). Klucz w `secrets/account.key`. To kupujący, nie użytkownik aplikacji.

#### Ruchy, ceny, ustawienia, księgowość

**`stock_movements`**: `PURCHASE`, `SALE`, `LOCATION_CHANGE`, `STATUS_CHANGE`, `ADJUSTMENT`. Wycena rynkowa też zapisuje `ADJUSTMENT` z `reference_type = 'market_value'`. Historia da się skasować pojedynczo (`delete_stock_movement`).

**`price_history`**: zmiana wyceny egzemplarza.

**`settings`** i **`app_settings`**: dwie tabele klucz/wartość. Waluta zapisu, waluta podglądu, kurs, konta API, sprzedawca WZ, hash importu.

**Księgowość** (`007`, `015`, `019`): `activity_limits`, `accounting_sales`, `accounting_purchases`, `accounting_costs`, `accounting_docs`, `accounting_audit`, `accounting_purchase_dismissed`, `price_corrections`.

`accounting_sales` to zdjęcie księgowe. `on_sale_created` kopiuje sumę `sale_items` do `line_total_grosze`. Dashboard księgowości (`accounting::dashboard`) sumuje `accounting_sales`, nie `sale_items`. Raporty magazynu (`db/reports.rs`) sumują `sale_items` przy `sales.reversed_at IS NULL`.

**`schema_migrations`**.

Nie ma tabel: użytkowników w SQLite, urządzeń, rewizji, sesji inwentaryzacji, ilości zbiorczej części, dostawców jako encji.

### 1.5 Magazyn ilościowy a egzemplarze

Obecny model nie ma wiersza „część, ilość 40” bez numeru. Każda sztuka na stanie to `inventory_items` z `instance_number`.

Rozróżnienie, które trzeba zachować:

| Byt | Tabela | Ilość |
|---|---|---|
| Produkt katalogu | `products` | 0..N egzemplarzy |
| Egzemplarz | `inventory_items` | zawsze 1 |
| Lista życzeń | `products.wanted_qty` | planowana ilość, nie stan półki |
| Import BrickLink/Rebrickable | plik | ilość w pliku rozwijana na egzemplarze przy imporcie |

Osobny model ilości dla części **nie istnieje**. Wprowadzenie go rozjechałoby przyjęcia, sprzedaż i raporty. Pierwsza wersja iOS zostaje przy egzemplarzach. Model ilościowy to osobny projekt, wspólny dla obu aplikacji.

### 1.6 Usuwanie egzemplarza

`inventory::delete_item`:

- `SOLD` — blokada;
- jest `sale_items` albo `stock_movements` — blokada `HasHistory`;
- inaczej kasuje zdjęcia, `price_history` i wiersz egzemplarza.

Inwentaryzacja nie może używać tej ścieżki. Brak ma zostawić wiersz.

### 1.7 Pulpit, raporty, finanse

`dashboard_stats` (`db/reports.rs`):

- liczba produktów;
- sztuki `IN_STOCK` + `RESERVED`;
- sztuki `SOLD`;
- wartość zakupu stanu: suma `purchase_price_grosze` (bez `allocated_extra_grosze`);
- szacunek rynkowy: suma `market_value_grosze` dla stanu;
- `unrealized_spread` = szacunek − zakup; to nie jest zysk;
- zysk zamknięty: suma `sale_items.result_grosze` dla sprzedaży niecofniętych;
- 5 ostatnich zakupów i sprzedaży.

`financial_report` / `warehouse_reports`: filtr lokalizacji, źródło ceny `Stored` / `Bricklink` / `Brickowl`. Przy BL/BO: `COALESCE(cena_katalogu, market_value)`. Wirtualny magazyn Wanted (`id = -1`) liczy `wanted_qty` i ceny docelowe; to nie jest stan.

`sales_stats.sales_count` to `COUNT(*)` pozycji `sale_items`, nie liczba dokumentów `sales`.

Brak serii czasowej wartości kolekcji. Jest `price_history` i daty dokumentów.

Sześć liczb, osobno:

| Nazwa | Źródło | Nie oznacza |
|---|---|---|
| Wartość zakupu stanu | `purchase_price_grosze` sztuk na stanie | wartości rynkowej |
| Szacunek rynkowy | wycena albo BL/BO | zysku ani gotówki |
| Przychód | suma cen sprzedaży | zysku |
| Koszty sprzedaży | zakup sprzedanych + prowizja + wysyłka + pakowanie + inne | kosztów księgowych DN |
| Wynik | `result_grosze` | szacunku niesprzedanych |
| Szacunek kolekcji | stan liczony ceną rynkową | pieniędzy na koncie |

`allocated_extra_grosze` jest na egzemplarzu i pozycji zakupu, ale obecne sumy pulpitu i raportów go pomijają. iOS ma powtórzyć to zachowanie, dopóki obie aplikacje nie zmienią definicji razem.

### 1.8 Import i eksport Desktop

| Format | Plik | Funkcje |
|---|---|---|
| KlockoRadar CSV | `db/import_csv.rs` | podgląd, import, eksport, cofnięcie, lista importów |
| Rebrickable CSV | `db/exchange.rs` | podgląd, import, eksport |
| BrickLink XML | `db/exchange.rs` | podgląd, import, eksport |
| Kopia SQLite | `db/backup.rs` | eksport pliku, kopie lokalne, przywracanie |
| PIT | `db/accounting.rs` `export_pit36` | Desktop |

Historia importu: zakupy z `order_number` `IMPORT-%`, `CSV %` albo `XML %`. Duplikat pliku: hash SHA-256 w `import.file_hashes` i w notatkach zakupu.

Tryb listy: `stock` / `wanted` / `both`.

iOS nie ma jeszcze żadnego z tych formatów.

### 1.9 BrickAir

`src-tauri/src/phone.rs`:

- HTTP, porty 8741–8746, bind `0.0.0.0`;
- token w query;
- brak TLS;
- `parse_scan`: `LW:numer:sku` albo sam tekst jako numer;
- `POST /find`, `/photo`, `/status`, `/sell`, `/sale-code`.

To skaner przeglądarki do bazy Desktop. Telefon nie ma własnej bazy. BrickAir nie jest synchronizacją. Zostaje, dopóki natywny skaner iOS nie przejdzie testów u właściciela.

Kody na egzemplarzu (`ItemCodes.tsx`): QR `LW:{numer}:{SKU}` oraz Code 39 z numeru egzemplarza.

### 1.10 `crates/domain`

Czysty Rust, bez SQLite i bez Tauri:

- `realized_result`, `stock_purchase_value`, `stock_market_value`, `unrealized_spread`;
- `ItemStatus`: tylko `InStock`, `Reserved`, `Sold`;
- `format_instance_number`, `next_instance_number` (`SKU.001`…`SKU.999`);
- limity działalności nierejestrowanej, marża w punktach bazowych.

FFI do iOS nie istnieje. `crate-type` biblioteki Tauri (`staticlib`, `cdylib`) nie obejmuje `lego-domain` jako osobnego artefaktu iOS.

### 1.11 Bezpieczeństwo Desktop dziś

- Baza SQLite nie jest szyfrowana SQLCipher. Plik da się otworzyć poza aplikacją.
- Klienci i konta API: AES-256-GCM, klucz poza plikiem bazy.
- Hasło resetu: Argon2, kasowanie.
- Hasło profilu: Argon2 w `profiles.json`.
- Brak konta internetowego BrickStock.
- Wsparcie: `DONATE_URL` = `https://buymeacoffee.com/lego.warehouse`. Ko-fi w kodzie nie ma.

---

## 2. Architektura nowego projektu Xcode

### 2.1 Zasady

1. BrickStock Mobile to pełna aplikacja kolekcji, magazynu i finansów. Działa bez komputera.
2. Własny plik SQLite w kontenerze aplikacji. Offline.
3. Osobny projekt Xcode. Desktop zostaje Tauri.
4. SwiftUI natywne. Bez kopii sidebara React.
5. Wspólny kontrakt danych i testy zgodności. Nie wspólny UI.
6. Synchronizacja później. Schemat od pierwszej wersji iOS ma miejsce na tożsamość rekordu.
7. BrickAir zostaje na Desktop.

Docelowy układ katalogów na dysku dewelopera (nie tworzyć teraz):

```
BrickStock/
  BrickStock-Desktop/     istniejące repozytorium
  BrickStock-iOS/         nowy projekt Xcode
```

Kontrakt danych żyje w repozytorium Desktop jako dokument wersjonowany, dopóki nie powstanie osobne repo kontraktu. **WYMAGA DECYZJI:** jedno repo z dwoma katalogami czy dwa repozytoria.

### 2.2 Wzorzec: MVVM + przypadki użycia + repozytoria

MVVM wystarcza dla SwiftUI. Czyste MVVM bez warstwy domeny skończy się SQL w widoku. Dlatego:

```
View (SwiftUI)
  → ViewModel (@Observable)
    → UseCase (reguła biznesowa, transakcja)
      → Repository (protokół)
        → SQLiteStore / FileStore / KeychainStore
```

- View: układ, dostępność, Dynamic Type. Zero SQL.
- ViewModel: stan ekranu, walidacja pól, mapowanie błędów na komunikaty.
- UseCase: jedna operacja magazynowa albo finansowa. Tu liczy się wynik sprzedaży, numer egzemplarza, zatwierdzenie inwentaryzacji.
- Repository: odczyt i zapis. Widok nie zna nazw tabel.
- Domain: typy wartości (`Grosze`, `ItemStatus`, `InstanceNumber`) bez UIKit.

Nawigacja: `NavigationStack` na iPhone, `NavigationSplitView` na iPad. Jeden zestaw ViewModeli, dwa układy.

Zależności: protokoły + wstrzyknięcie w `AppEnvironment`. Bez kontenera DI z zewnątrz na start.

### 2.3 FFI `crates/domain` kontra natywny Swift

| Kryterium | FFI Rust | Swift + kontrakt |
|---|---|---|
| Zakres `crates/domain` | mały: grosze, numer, limity DN | ten sam zakres da się przepisać |
| Reszta reguł | i tak w `src-tauri/src/db` i `validation` | i tak trzeba napisać w Swift |
| Build iOS | wymaga `aarch64-apple-ios`, XCFramework, nagłówków C | zwykły target Xcode |
| Debug | dwa języki, dwa debugery | jeden język |
| Test zgodności | i tak potrzebny | i tak potrzebny |
| Ryzyko | ABI, panic, stringi, pamięć | rozjazd implementacji bez testów |

Rekomendacja: **natywna implementacja Swift** reguł z `crates/domain` i walidacji, plus zestaw testów zgodności Desktop–iOS na tych samych wektorach. FFI nie wchodzi do pierwszej wersji.

Uzasadnienie: `crates/domain` nie zawiera schematu, sprzedaży, przyjęć ani raportów. FFI oszczędziłoby kilkadziesiąt funkcji i dodałoby łańcuch builda, którego ta maszyna i tak nie ma. Bezpieczniej zamrozić wektory testowe (JSON) i wymagać identycznego wyniku po obu stronach.

Gdy później dojdą limity DN na iOS, te same wektory obejmują `quarterly_limit_grosze` i `due_revenue_grosze`.

### 2.4 Stos iOS

| Obszar | Wybór | Uwaga |
|---|---|---|
| UI | SwiftUI | iOS 17+ jako cel praktyczny; **WYMAGA WERYFIKACJI** wobec Xcode 26 |
| Stan | Observation (`@Observable`) | |
| SQLite | GRDB.swift albo SQLite.swift | decyzja przy pierwszym projekcie; systemowy SQLite też wystarczy na start |
| Zdjęcia | pliki w kontenerze + metadane w SQLite | blob jak Desktop albo plik; patrz §5 |
| Skaner | VisionKit `DataScannerViewController`, zapas AVFoundation + Vision | |
| Sekrety | Keychain | |
| Biometria | LocalAuthentication | |
| Pliki | Document Picker, File Provider | |
| Sieć sync | Network.framework, TLS | później |
| Wykresy | Swift Charts | w systemie, bez nowej biblioteki na start |
| Testy | XCTest + XCUITest | |

Nie dodawać teraz zależności. To tylko projekt.

SQLCipher: Desktop go nie używa. iOS na start też nie. Szyfrowanie pliku bazy to wspólna decyzja obu aplikacji. Do tego czasu: Data Protection iOS (`NSFileProtectionComplete`) i Keychain.

---

## 3. Struktura katalogów BrickStock-iOS

Propozycja. Nie tworzyć.

```
BrickStock-iOS/
  BrickStock.xcodeproj
  BrickStock/
    App/
      BrickStockApp.swift
      AppEnvironment.swift
      RootView.swift
    Domain/
      Money.swift
      InstanceNumber.swift
      ItemStatus.swift
      ProductType.swift
      ScanPayload.swift
      AccountingRules.swift          później, PIT
    Data/
      SQLite/
        DatabasePool.swift
        Migrator.swift
        Migrations/                  kopia kontraktu schematu
      Repositories/
      Mapping/
    Features/
      Profiles/
      Dashboard/
      Catalog/
      Stock/
      Locations/
      Stocktake/
      Scanner/
      Purchases/
      Sales/
      Customers/
      Finance/
      Reports/
      Wishlist/
      Valuation/
      History/
      ImportExport/
      Settings/
      Sync/                          szkielet, bez protokołu sieciowego na start
      Accounting/                    później
    SharedUI/
    Resources/
      Localizable.xcstrings          pl, en, de
      Assets.xcassets
    Security/
      KeychainStore.swift
      AppLock.swift
  BrickStockTests/
  BrickStockUITests/
  Docs/
    DATA_CONTRACT.md                 kopia albo odnośnik
  README.md
```

Moduły Swift Package można wydzielić później (`BrickStockDomain`, `BrickStockData`). Na start jeden target aplikacji + dwa targety testów. Mniej tarcia w Xcode.

---

## 4. Proponowane moduły Swift

| Moduł | Odpowiedzialność | Źródło reguł Desktop |
|---|---|---|
| `Domain` | grosze, numer `SKU.NNN`, status, typ produktu, ładunek skanu | `crates/domain`, `phone::parse_scan`, `product_types` |
| `Catalog` | produkty, typy własne, zdjęcie SKU | `db/products.rs`, `validation/product.rs` |
| `Stock` | egzemplarze, zdjęcia, status, lokalizacja | `db/inventory.rs` |
| `Locations` | drzewo, `code`, `STOCK`/`PROMO` | `db/locations.rs` |
| `Purchases` | przyjęcie, koszty dodatkowe, alokacja | `db/receipts.rs`, `allocate_extra_grosze` |
| `Sales` | sprzedaż wielu sztuk, gratis PROMO, WZ, korekta, cofnięcie | `db/sales.rs` |
| `Customers` | payload klienta, szyfrowanie | `db/customers.rs`, `db/secret.rs` |
| `Wishlist` | `wanted`, ilość, cena docelowa | `db/products.rs` |
| `Valuation` | `market_value`, `price_history` | `db/reports.rs` `update_market_value` |
| `Finance` | sześć liczb, okresy, filtry | `db/reports.rs` |
| `Reports` | magazyny, Wanted, porównanie | `warehouse_reports` |
| `Stocktake` | sesja, linie, zatwierdzenie | nowy kontrakt, brak kodu Desktop |
| `Scanner` | aparat, kody, wyszukanie | `parse_scan` + natywny aparat |
| `ImportExport` | CSV/XML, Document Picker | `import_csv.rs`, `exchange.rs` |
| `Profiles` | lista, otwarcie, hasło | `db/profiles.rs` |
| `Security` | Keychain, Face ID, blokada tła | brak na Desktop |
| `Backup` | kopia pliku SQLite + zdjęcia | `db/backup.rs` |
| `Sync` | kolejka, skrzynka konfliktów | brak; tylko przygotowanie |
| `Accounting` | DN, PIT | `db/accounting.rs`; nie w pierwszym wydaniu iOS |
| `Settings` | język, waluta, motyw, skaner | `db/settings.rs` |

Każdy moduł Feature: widoki iPhone, widoki iPad, ViewModel, UseCase.

---

## 5. Architektura SQLite na iOS

### 5.1 Plik i katalogi profilu

```
Application Support/BrickStock/
  profiles.json
  device.json                 device_id
  profiles/{profile_id}/
    warehouse.sqlite
    warehouse.sqlite-wal
    warehouse.sqlite-shm
    catalog-images/
    secrets/account.key
    backups/
    accounting-docs/          gdy wejdzie księgowość
```

Jeden profil = jeden plik. Brak `profile_id` w wierszach kolekcji. Ten sam model co Desktop.

### 5.2 Zgodność schematu

iOS startuje od schematu **kontraktu v1**, który opisuje tabele Desktop po migracji 20 plus kolumny tożsamości, gdy kontrakt je doda.

Dwie drogi:

**A. iOS v1 = schemat Desktop 20, bez `sync_id`.** Szybciej. Potem obie aplikacje dostają tę samą migrację tożsamości. Sync nie startuje wcześniej.

**B. iOS od razu ze schematem kontraktu sync.** Desktop musi dostać tę migrację zanim jakikolwiek eksport/sync ruszy.

Rekomendacja: **B w kontrakcie, A dopuszczalne tylko dla prototypu UI na pustej bazie.** Prototyp nie może udawać zgodności z Desktop.

Migrator iOS stosuje te same numery wersji co Desktop. SQL jest częścią kontraktu, nie „podobnym” schematem.

### 5.3 Tożsamość rekordu

Lokalne `INTEGER PRIMARY KEY` zostają kluczami SQLite. Nie są identyfikatorami globalnymi.

Każdy synchronizowany wiersz dostaje:

| Kolumna | Typ | Znaczenie |
|---|---|---|
| `sync_id` | TEXT UUID | stały identyfikator rekordu |
| `rev` | INTEGER | licznik lokalnych zmian, od 1 |
| `parent_rev` | INTEGER NULL | rewizja, z której powstała ta |
| `updated_by` | TEXT | `device_id` |
| `deleted_at` | TEXT NULL | grób; wiersz zostaje |

`updated_at` zostaje dla człowieka. Nie rozstrzyga konfliktu.

Tabele do objęcia: `products`, `custom_product_types`, `locations`, `inventory_items`, `inventory_photos` (metadane), `purchases`, `purchase_items`, `sales`, `sale_items`, `customers`, `stock_movements`, `price_history`. Później `stocktakes`, `stocktake_lines`.

Poza pierwszą paczką sync: `accounting_*`, liczniki dokumentów, `settings` urządzenia, klucze API.

### 5.4 Zdjęcia

Desktop: blob w `inventory_photos`, plik dla obrazu SKU.

iOS: ten sam kontrakt logiczny. Implementacja może trzymać bajty w pliku i w SQLite tylko `content_sha256` + ścieżkę, o ile eksport/sync odtwarza blob Desktop. **WYMAGA DECYZJI** w kontrakcie: blob w SQLite (zgodność 1:1 z Desktop) albo plik + hash (lżejsza baza telefonu).

Do czasu decyzji iOS zapisuje blob tak jak Desktop. Łatwiej porównać kopie.

Limit 8 MB jak `MAX_PHOTO_BYTES`.

### 5.5 Szyfrowanie klientów

iOS musi użyć tego samego AES-256-GCM i prefiksu `lw1.`, inaczej kopia Desktop nie otworzy klientów. Klucz 32 B w Keychain oraz kopia w `secrets/account.key` profilu, żeby backup Desktop/iOS dało się uzgodnić. **WYMAGA WERYFIKACJI** formatu pliku klucza w `secret.rs` przy implementacji.

### 5.6 Integralność

- `foreign_keys = ON`, WAL, transakcja na każdą operację magazynową.
- Zatwierdzenie inwentaryzacji: jedna transakcja.
- Sprzedaż: jedna transakcja (nagłówek, pozycje, status, ruch, licznik WZ).
- Przyjęcie: jedna transakcja (produkty, egzemplarze, zakup, ruchy, alokacja extra).

---

## 6. Mapa ekranów iPhone

Nawigacja dolna, pięć pozycji. Skaner w środku, duży hit target.

```
[Pulpit] [Kolekcja] [Skan] [Magazyn] [Więcej]
```

**Więcej:** sprzedaż, zakupy, życzenia, finanse, raporty, inwentaryzacja, klienci, lokalizacje, historia, import/eksport, ustawienia, księgowość (gdy wejdzie).

### 6.1 Przepływy

1. Start → blokada (tryb 2) albo lista profili (tryb 1) → pulpit.
2. Skan → trafienie egzemplarza → karta sztuki → sprzedaj / przenieś / zdjęcie.
3. Skan → SKU bez sztuki → karta produktu → dodaj przyjęcie albo dodaj do życzeń.
4. Kolekcja → produkt → lista egzemplarzy → szczegół sztuki.
5. Magazyn → filtr lokalizacji/statusu → szczegół → historia ruchów.
6. Przyjęcie → SKU, ilość, koszt, dostawa, lokalizacja → N egzemplarzy.
7. Sprzedaż → skan sztuk → klient → koszty → zapis WZ.
8. Inwentaryzacja → zakres → skan „jest” → ręczne „brak” → podsumowanie → zatwierdzenie.
9. Sync (później) → Ustawienia → Synchronizuj teraz → skrzynka konfliktów.

### 6.2 Ekrany

| Ekran | Zawartość |
|---|---|
| Lista profili | nazwa, kłódka, dodaj, usuń |
| Hasło / Face ID | odblokowanie |
| Pulpit | sztuki, zakup stanu, szacunek, wynik, ostatnie ruchy, skróty |
| Kolekcja | szukaj, filtr typu/serii, lista produktów |
| Produkt | dane, zdjęcie, egzemplarze, wanted |
| Magazyn | egzemplarze, status, lokalizacja |
| Sztuka | numer, koszt, wycena, zdjęcia, notatki, ruchy |
| Skaner | podgląd, latarka, ręczne wpisanie |
| Przyjęcie | formularz, alokacja dostawy |
| Sprzedaż | koszyk sztuk, koszty, klient |
| Życzenia | lista, cena, ilość, przenieś do kolekcji przez przyjęcie |
| Finanse | okres, kafle, wykres |
| Raporty | magazyny, Wanted, źródło ceny |
| Inwentaryzacja | sesje, liczenie, podsumowanie |
| Ustawienia | język, waluta, motyw, profile, kopia, sync, o aplikacji |

Obsługa jedną ręką: główne akcje na dole, pola min. 44 pt, Dynamic Type.

---

## 7. Mapa ekranów iPad

Sidebar zamiast dolnego paska.

```
Sidebar                         Treść
Pulpit                          kafle + ostatnie operacje
Kolekcja                        lista | szczegół produktu | egzemplarze
Magazyn                         lista | szczegół sztuki
Inwentaryzacja                  sesja | linie | podsumowanie
Sprzedaż                        historia | dokument
Zakupy                          historia | przyjęcie
Życzenia                        lista | produkt
Finanse                         filtry | kafle | wykres
Raporty                         magazyny | tabela | wykres
Skaner                          pełny ekran albo kolumna
Ustawienia                      grupy
```

`NavigationSplitView` trzy kolumny tam, gdzie Desktop ma listę i szczegół. Inwentaryzacja: lista oczekujących po lewej, skan i liczniki po prawej.

Skaner na iPadzie: pełny ekran z aparatu albo okno w inwentaryzacji. Nie chować skanera w „Więcej”.

Klawiatura sprzętowa: skróty wyszukiwania. To dodatek, nie warunek.

---

## 8. Profile i bezpieczeństwo

### 8.1 Model

Profil = osoba + kolekcja + ustawienia + własny SQLite + własny katalog sekretów.

- Wiele profili na jednym urządzeniu.
- Ten sam `profile_id` na Desktop i iOS dopiero po świadomym parowaniu.
- Brak konta internetowego.
- Hasło profilu opcjonalne, min. 8 znaków, jak Desktop.
- Hasło resetu zostaje hasłem kasowania wewnątrz otwartego profilu.

Migracja istniejącej bazy Desktop: profil `Domyślny` wskazuje `warehouse.sqlite`. Bez kopiowania rekordów. To już jest w `profiles::prepare`.

iOS nie importuje `warehouse.sqlite` automatycznie. Pierwsze przeniesienie danych: kopia pliku albo późniejszy sync. **WYMAGA WERYFIKACJI** procedury „otwórz kopię Desktop na iOS” (WAL, ścieżki zdjęć katalogu, klucz klientów).

### 8.2 Desktop

Zawsze ekran wyboru profilu przy starcie, także gdy profil jest jeden. Tak działa obecny `ProfileGate`. Hasło tylko gdy profil je ma.

### 8.3 iOS — dwa tryby urządzenia

Zapis w ustawieniach urządzenia, nie w synchronizowanej kolekcji.

**Tryb 1.** Zawsze lista profili. Hasło tylko gdy profil je ma.

**Tryb 2.** Przy każdym wejściu: hasło albo Face ID / kod urządzenia. Face ID odblokowuje wpis Keychain z sekretem profilu. Profil bez hasła w trybie 2 nie ma czego chronić. Aplikacja mówi to wprost i proponuje hasło albo powrót do trybu 1.

### 8.4 Keychain, biometria, tło

- Hash Argon2 może zostać do weryfikacji hasła.
- Face ID wymaga sekretu w Keychain (`kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly` albo `WhenUnlockedThisDeviceOnly`). **WYMAGA WERYFIKACJI** wybranej klasy dostępności.
- `LAContext`, `NSFaceIDUsageDescription`.
- Wejście w tło: zasłona UI (`privacy screen`), zamknięcie bazy po czasie, ponowna blokada w trybie 2.
- Przełączenie profilu zamyka połączenie SQLite i czyści klucz z pamięci, jak `secret::clear_key` na Desktop.

### 8.5 Baza lokalna

- Data Protection na plikach profilu.
- Klucz klientów w Keychain.
- Backup iCloud: wyłączyć dla plików kolekcji albo szyfrować. Domyślnie kolekcja nie idzie do iCloud. **WYMAGA WERYFIKACJI** entitlementów.
- Brak SQLCipher na start, zgodnie z Desktop.

---

## 9. Projekt wszystkich funkcji

Każdy punkt opisuje zachowanie iOS. Zgodność z Desktop jest warunkiem, nie ozdobą.

### 9.1 Pulpit

Kafle z `dashboard_stats`:

- liczba produktów;
- sztuki na stanie (`IN_STOCK` + `RESERVED`);
- sztuki sprzedane;
- wartość zakupów stanu;
- szacunek kolekcji;
- różnica szacunku i zakupu, podpisana jako szacunek, nie zysk;
- zysk zamknięty;
- 5 ostatnich zakupów i sprzedaży.

Skróty: skan, przyjęcie, sprzedaż, inwentaryzacja, życzenia.

Pusta baza: komunikat i przycisk pierwszego przyjęcia.

### 9.2 Kolekcja i katalog

- Lista produktów z wyszukiwaniem SKU, nazwy, serii.
- Filtr typu, w tym `CUSTOM:`.
- Szczegół: SKU, nazwa, typ, seria, rok, liczba elementów, opis, notatki, zdjęcie SKU, ceny BL/BO jeśli są.
- Lista posiadanych egzemplarzy.
- Dodanie i edycja produktu. Walidacja jak `validate_product_input`.
- Usunięcie produktu tylko gdy Desktop na to pozwala. **WYMAGA WERYFIKACJI** `delete_product` przed implementacją iOS.

Typ `PART` jest typem katalogu. Nadal egzemplarz z numerem, nie kubełek ilości.

### 9.3 Magazyn

- Lista egzemplarzy: numer, SKU, status, lokalizacja, koszt, wycena, zdjęcie.
- Filtry: status, lokalizacja, typ, stan, zdjęcia.
- Szczegół: wszystkie pola `InventoryItem`, galeria, notatki, historia ruchów, historia cen.
- Zmiana lokalizacji → ruch `LOCATION_CHANGE`.
- Zmiana statusu `IN_STOCK` ↔ `RESERVED` → ruch `STATUS_CHANGE` albo `ADJUSTMENT` (Desktop BrickAir używa `ADJUSTMENT` z notatką `telefon`; iOS ma ustalić jeden typ w kontrakcie). **WYMAGA DECYZJI.**
- Druk etykiety: na iOS AirPrint / PDF z QR `LW:numer:SKU` i Code 39.

Lokalizacje: drzewo, `code`, `STOCK`/`PROMO`.

### 9.4 Inwentaryzacja

Patrz §11. Desktop jeszcze tego nie ma. Kontrakt musi powstać przed implementacją na którejkolwiek stronie.

### 9.5 Skaner

Patrz §12.

### 9.6 Zakupy i sprzedaż

**Zakup / przyjęcie**

- data, dostawca (tekst), numer zamówienia, notatki;
- linie: produkt istniejący albo nowy, ilość 1–999, koszt jednostkowy albo lista kosztów;
- koszty dodatkowe przyjęcia, alokacja jak `allocate_extra_grosze` (reszta groszy po największej części ułamkowej);
- lokalizacja wymagana;
- stan egzemplarza: New / Used / Sealed / Complete / Incomplete;
- powstają egzemplarze, `purchase_items`, ruchy `PURCHASE`, dokument `PZ` jeśli Desktop go nadaje. **WYMAGA WERYFIKACJI** czy każde przyjęcie Desktop woła `allocate_doc_number("PZ")`.

Brak osobnej tabeli dostawców. iOS nie wprowadza jej sam.

**Sprzedaż**

- jedna albo wiele sztuk `IN_STOCK`/`RESERVED`;
- cena na linię;
- prowizja, wysyłka, pakowanie, inne — na dokumencie albo na linii, zgodnie z Desktop. Obecny `SaleInput` trzyma koszty na pierwszej linii / nagłówku wywołania; `extra_items` mają własną cenę. **WYMAGA WERYFIKACJI** rozłożenia kosztów przy sprzedaży wielu sztuk w `create_sale` / `update_sale` przed kodem iOS;
- klient istniejący albo szkic;
- gratis tylko z `PROMO`, cena 0;
- wynik linii zapisany w `result_grosze`;
- WZ `WZ n/rok`;
- korekta i cofnięcie z `reversed_at`;
- historia.

Dwa urządzenia wystawiające WZ zderzą liczniki. Do czasu sync: iOS może nadawać WZ lokalnie. Przy pierwszym sync: dokument WZ tworzy jeden węzeł albo numer dostaje prefiks urządzenia. Rekomendacja z planu 0.1.6: pierwszy sync — WZ wystawia Desktop, iOS czyta. iOS i tak musi umieć sprzedać offline; wtedy lokalny licznik i późniejsze uzgodnienie numerów w skrzynce. **WYMAGA DECYZJI** przed sync, nie przed pierwszym iOS offline.

### 9.7 Finanse i raporty

Patrz §10.

### 9.8 Lista życzeń

- produkty z `wanted = 1`;
- wyszukiwanie i filtr typu;
- `wanted_qty` 1–999, `wanted_price_grosze`;
- brak kolumny priorytetu w schemacie. Priorytet wymaga zmiany kontraktu obu aplikacji. Do tego czasu sortowanie po cenie docelowej, nazwie, dacie. Nie udawać priorytetu w notatkach;
- przeniesienie do kolekcji = przyjęcie egzemplarzy, potem zdjęcie flagi wanted albo zmniejszenie ilości. **WYMAGA WERYFIKACJI** zachowania Desktop przy przyjęciu produktu z wanted.

Pobranie cen BL/BO: opcjonalne, wymaga kluczy API na tym urządzeniu. Klucze nie jadą w sync.

### 9.9 Import i eksport

iOS obsługuje te same formaty co Desktop, przez Document Picker:

1. KlockoRadar CSV — podgląd, import, eksport, wykrycie ponownego importu po hashu.
2. Rebrickable CSV.
3. BrickLink XML.
4. Eksport kopii SQLite.
5. Cofnięcie importu, jeśli Desktop na to pozwala (`undo_csv_import`).

Kontrola duplikatów: hash pliku + istniejące SKU. Raport: wiersze przyjęte, pominięte, błędy z numerem wiersza.

Nie zakładać zgodności parsera, dopóki testy nie przepuszczą tych samych plików wzorcowych przez Desktop i iOS.

PIT export zostaje na Desktop w pierwszym wydaniu iOS.

### 9.10 Ustawienia

- język pl/en/de;
- waluta zapisu i waluta podglądu (`PLN`, `EUR`, `USD`, `GBP`, `CZK`);
- motyw;
- skaner: latarka, dźwięk, preferowany silnik;
- profile i tryb blokady;
- synchronizacja (ekran przygotowany, przycisk nieaktywny do czasu protokołu);
- kopie zapasowe;
- informacje o aplikacji, wersja schematu;
- wsparcie twórcy: link zewnętrzny. Obecny Desktop ma Buy Me a Coffee. Ko-fi to życzenie, nie stan kodu.

Konta BrickLink / Rebrickable / BrickOwl / KlockoRadar: iOS może je mieć, bo katalog i ceny są częścią kolekcji. Każde urządzenie łączy serwis samo. Sekrety w Keychain.

Aktualizacje GitHub z Desktop nie dotyczą App Store.

### 9.11 Wycena i historia

Osobne ekrany, bo Desktop je ma. Zmiana `market_value_grosze` dopisuje `price_history` i ruch `ADJUSTMENT`. Sprzedanej sztuki nie wyceniać.

### 9.12 Klienci

Lista, edycja, ban, ocena przy sprzedaży, historia zakupów klienta. Payload szyfrowany.

### 9.13 Księgowość

Pierwsze wydanie iOS: brak PIT, brak limitu DN, brak dokumentów księgowych.

Docelowo: te same tabele `accounting_*`, te same funkcje `crates/domain::accounting`. Wejście dopiero po zgodności sprzedaży i zakupów. Nie liczyć przychodu księgowego z `sale_items` i `accounting_sales` naraz.

---

## 10. Projekt finansów i raportów

### 10.1 Jedno źródło prawdy

Wspólne definicje, nie wspólny ekran:

| Liczba | Definicja zgodna z `db/reports.rs` |
|---|---|
| Stan | `status IN ('IN_STOCK','RESERVED')` |
| Wartość zakupu stanu | `SUM(purchase_price_grosze)` stanu |
| Szacunek | `SUM(market_value)` albo `COALESCE(bl/bo, market_value)` |
| Różnica | szacunek − zakup |
| Przychód | `SUM(sale_price_grosze)` pozycji sprzedaży niecofniętych |
| Koszty sprzedaży | sumy prowizji, wysyłki, pakowania, innych |
| Wynik | `SUM(result_grosze)` pozycji niecofniętych |
| Liczba „sprzedaży” w raporcie magazynu | liczba pozycji `sale_items`, jak dziś |

Filtry iOS, których Desktop jeszcze nie ma w `financial_report`: okres, typ produktu. To nowe zapytania. Muszą powstać najpierw jako kontrakt SQL albo jako wektory testowe, potem w obu aplikacjach. Nie wolno, żeby iOS liczył okres, a Desktop nie, i żeby obie liczby nazywały się tak samo.

`allocated_extra_grosze`: poza sumą, dopóki kontrakt tego nie zmieni.

### 10.2 Finanse na iOS

- przychód, koszty sprzedaży, wynik;
- rentowność: wynik / przychód, bez dzielenia przez zero;
- wartość zakupów w okresie: suma pozycji przyjęć;
- wartość magazynu i szacunek;
- dzień / miesiąc / rok z `sale_date` i `purchase_date`;
- filtr typu produktu i lokalizacji;
- wykres Swift Charts.

Szacunek rynkowy nigdy nie wchodzi do wyniku.

Brak dziennego salda kolekcji w danych. Wykres „wartość rok temu” wymaga historii albo podpisu „stan na dziś”.

### 10.3 Raporty osobno od księgowości

Raporty:

- stan magazynów;
- wartość magazynów;
- porównanie lokalizacji;
- szacunek i źródło ceny;
- zestawienie kolekcji;
- statystyki egzemplarzy;
- wiersz Wanted.

Księgowość (później): płatności, dokumenty, koszty poza sztuką, PIT, limit DN.

Dwa działy. Wspólne liczby wołają jedną funkcję domeny.

### 10.4 Pułapka podwójnego liczenia

- Raport magazynu: `sale_items` + `sales.reversed_at IS NULL`.
- Księgowość: `accounting_sales.line_total_grosze`.
- `on_sale_created` już kopiuje sumę pozycji do księgi.

Kafelek UI ma jedno źródło, podpisane w kodzie. Test: sprzedaż dwóch sztuk nie podwaja przychodu.

---

## 11. Projekt inwentaryzacji

Desktop nie ma tej funkcji. Poniższy projekt jest kontraktem dla obu aplikacji.

### 11.1 Zakres obecnego schematu

- Liczymy egzemplarze.
- Status `MISSING` nie przejdzie przez obecny CHECK.
- Typ ruchu `ADJUSTMENT` już jest.
- Produkt bez egzemplarza nie jest stanem półki.

### 11.2 Sesja

Stany sesji: `open`, `approved`, `cancelled`.

1. Utworzenie: nazwa, data, zakres.
2. Zakres: cały magazyn, wybrane lokalizacje, opcjonalnie typ produktu albo SKU.
3. Linie oczekujące: sztuki `IN_STOCK` i `RESERVED` w zakresie. `SOLD` nie wchodzi.
4. Stan linii: `unchecked`, `found`, `missing`, `surplus`.
5. Skan albo ręczne oznaczenie `found`.
6. `unchecked` zostaje nietknięte. To nie jest brak.
7. Brak tylko po geście użytkownika.
8. Nadwyżka: fizyczna sztuka bez oczekiwanego wiersza. Szkic nowego egzemplarza. Bez cichego zakupu.
9. Podsumowanie: znalezione, braki, nadwyżki, niesprawdzone.
10. Zamknięcie aplikacji nie kasuje sesji `open`. Wznowienie wraca do listy.
11. Zatwierdzenie: drugie potwierdzenie, jedna transakcja.
12. Historia sesji zostaje.

Otwarta sesja nie zmienia `inventory_items`.

Druga otwarta sesja na nachodzący zakres: blokada.

### 11.3 Zatwierdzenie

Nie kasować egzemplarza. Nie ruszać `purchases`, `purchase_items`, `sales`, `sale_items`.

**Brak:**

- `stock_movements.movement_type = 'ADJUSTMENT'`;
- `from_status` = dotychczasowy, `to_status = 'MISSING'`;
- `inventory_items.status = 'MISSING'`;
- zakup i sprzedaż zostają;
- sztuka znika ze stanu dostępnego do sprzedaży i z sum stanu (`counts_toward_stock` dziś zna tylko InStock i Reserved — kontrakt musi wyłączyć `MISSING` tak samo jak `SOLD`).

**Nadwyżka:**

- nowy egzemplarz, numer z reguły `SKU.NNN`;
- koszt 0 albo kwota wpisana ręcznie;
- źródło opisane jako inwentaryzacja;
- ruch `ADJUSTMENT`;
- bez fikcyjnego wiersza `purchases`.

**RESERVED uznane za brak:** ten sam zapis, komunikat że sztuka była wstrzymana.

Cofnięcie zatwierdzonej sesji: osobna operacja, przywraca status z ruchu. Nie wchodzi do pierwszej wersji, dopóki obie aplikacje nie uzgodnią reguły. Do tego czasu zatwierdzenie jest trwałe, a pomyłka idzie korektą ręczną ze śladem w historii.

### 11.4 Zmiana schematu wymagana przed kodem

1. Przebudowa `inventory_items` z CHECK zawierającym `MISSING`.
2. Tabele `stocktakes` i `stocktake_lines`.
3. `ItemStatus` w `crates/domain` i w Swift.
4. Wszystkie zapytania stanu: wykluczyć `MISSING`.

Bez tej migracji iOS nie może zapisać braku zgodnie z wymaganiem.

Propozycja tabel (nie tworzyć teraz):

```
stocktakes (
  id, sync_id, name, status, scope_json,
  started_at, closed_at, approved_at,
  rev, parent_rev, updated_by, deleted_at
)
stocktake_lines (
  id, stocktake_id, inventory_item_id NULL,
  sync_id, expected_status, found_state,
  note, photo_id,
  rev, parent_rev, updated_by, deleted_at
)
```

`inventory_item_id` NULL tylko dla nadwyżki przed utworzeniem sztuki.

---

## 12. Projekt natywnego skanera

### 12.1 Silniki

| API | Rola |
|---|---|
| `DataScannerViewController` | pierwszy wybór: kody, podświetlenie, latarka systemowa. iOS 16+, Neural Engine. `isSupported` i `isAvailable` osobno od wersji systemu |
| AVFoundation `AVCaptureMetadataOutput` | zapas na urządzenia bez Data Scanner; Code 39, QR, EAN, Code 128 |
| Vision `VNDetectBarcodesRequest` | zapas gdy metadata output słabo czyta; większy koszt CPU |

`DataScannerViewController` nie jest widokiem SwiftUI. Most: `UIViewControllerRepresentable`.

Uprawnienie: `NSCameraUsageDescription`.

### 12.2 Obsługiwane kody

- QR z ładunkiem `LW:{instance}:{sku}` — format Desktop;
- Code 39 z numerem egzemplarza — etykieta Desktop;
- EAN-13 / EAN-8 / UPC — SKU albo kod handlowy, potem wyszukiwanie;
- Code 128 — zapas;
- wpis ręczny tego samego tekstu.

Parser: odpowiednik `phone::parse_scan`. Prefiks `LW:` / `lw:`.

### 12.3 Po odczycie

1. Szukaj `instance_number`.
2. Gdy brak: szukaj SKU wśród sztuk nie `SOLD`.
3. Jedno trafienie: karta.
4. Wiele trafień: lista wyboru.
5. Zero trafień: produkt w katalogu albo „dodaj do kolekcji” / „dodaj do życzeń”.
6. W inwentaryzacji: trafienie oznacza `found`, bez otwierania pełnej karty.

### 12.4 Trudne światło

- latarka;
- `qualityLevel` Data Scanner;
- komunikat gdy `isAvailable == false`;
- ręczne wyszukiwanie zawsze widoczne.

### 12.5 BrickAir

Zostaje na Desktop. iOS nie woła portów 8741–8746 i nie traktuje BrickAir jako sync.

---

## 13. Wspólny kontrakt danych

### 13.1 Dokument

Propozycja pliku: `docs/BRICKSTOCK_DATA_CONTRACT.md` w repozytorium Desktop, wersja `contract_version`.

Kontrakt jest niezależny od React i SwiftUI. Zawiera:

- listę tabel i kolumn;
- typy i CHECK;
- enumy;
- jednostki pieniędzy;
- format dat;
- reguły numeracji;
- listę operacji i ich skutki w tabelach;
- wektory testowe.

### 13.2 Identyfikatory

| Pole | Format | Gdzie |
|---|---|---|
| `profile_id` | UUID | `profiles.json`, nie wiersze kolekcji |
| `device_id` | UUID | plik urządzenia, raz |
| `sync_id` | UUID | każdy synchronizowany rekord |
| lokalne `id` | INTEGER | tylko wewnątrz jednego pliku SQLite |

Zakaz: paczka sync, import między urządzeniami albo scalanie po samym `id`.

### 13.3 Pieniądze

- `INTEGER` grosze (1/100 jednostki waluty zapisu);
- waluta zapisu w ustawieniach profilu;
- waluta podglądu nie zmienia zapisanych kwot;
- max wejścia UI jak `MAX_MONEY_GROSZE = 9_999_999_999`;
- zakaz `Double` w zapisie i w sumach.

### 13.4 Daty

- data biznesowa: `YYYY-MM-DD`, bez strefy;
- znacznik zdarzenia: UTC, jeden uzgodniony format. Dziś Desktop pisze `datetime('now')` bez `Z`. Kontrakt v1 może to zostawić i opisać jako UTC. Zmiana formatu to migracja obu aplikacji. **WYMAGA DECYZJI.**

### 13.5 Enumy i statusy

| Pole | Wartości dziś | Plan |
|---|---|---|
| `inventory_items.status` | `IN_STOCK`, `RESERVED`, `SOLD` | dodać `MISSING` |
| `stock_movements.movement_type` | `PURCHASE`, `SALE`, `LOCATION_CHANGE`, `STATUS_CHANGE`, `ADJUSTMENT` | bez zmian na start |
| `locations.kind` | `STOCK`, `PROMO` | bez zmian |
| `product_type` | 8 wbudowanych + `CUSTOM:` | bez zmian |
| `condition_label` | New, Used, Sealed, Complete, Incomplete | bez zmian |
| sesja inwentaryzacji | brak | `open`, `approved`, `cancelled` |
| linia inwentaryzacji | brak | `unchecked`, `found`, `missing`, `surplus` |

### 13.6 Usuwanie

- sprzedaż: soft, `reversed_at`;
- inwentaryzacja: brak = `MISSING`, nie `DELETE`;
- sync: `deleted_at`, wiersz zostaje;
- twarde `DELETE` egzemplarza tylko gdy Desktop dziś na to pozwala (brak historii).

### 13.7 Format wymiany (później)

Paczka profilu, nie zrzut całego dysku:

```
manifest.json     contract_version, profile_id, device_id, schema_version
changes.jsonl     rekordy zmiana po zmianie
photos/           pliki po sha256
```

Szczegóły w §14. Teraz tylko rezerwacja nazw w kontrakcie.

### 13.8 Operacje, które muszą mieć identyczny skutek

1. Przyjęcie N sztuk z kosztem i dostawą.
2. Alokacja `extra_costs_grosze`.
3. Nadanie `SKU.NNN`.
4. Sprzedaż jednej i wielu sztuk, wynik `result_grosze`.
5. Gratis z PROMO.
6. Cofnięcie sprzedaży.
7. Zmiana lokalizacji i statusu.
8. Wycena i `price_history`.
9. Sumy pulpitu i raportu magazynu.
10. Import tego samego CSV/XML.
11. Zatwierdzenie inwentaryzacji (gdy funkcja powstanie).

---

## 14. Przygotowanie synchronizacji

Nie implementować teraz. Aplikacje mają być gotowe na później.

### 14.1 Założenia

- lokalne SQLite, praca offline;
- Wi-Fi, bez chmury i bez konta;
- ręcznie: „Synchronizuj teraz”;
- automatycznie: gdy para jest zapisana i oba urządzenia są w sieci;
- parowanie z potwierdzeniem kodu na obu ekranach;
- kanał szyfrowany;
- zdjęcia po hashu treści;
- tylko sparowany profil.

BrickAir nie wozi kolekcji.

### 14.2 Pola konfliktu

`device_id`, `profile_id`, `record_id` (= `sync_id`), `rev`, `parent_rev`, `updated_by`, `deleted_at`.

Zakaz rozstrzygania po samym `updated_at`. Zegary się rozjeżdżają.

Reguła:

- ta sama `rev`, którą druga strona już ma: nic;
- `rev` większa i `parent_rev` wskazuje znaną rewizję: przyjąć;
- dwie różne rewizje z tym samym przodkiem: konflikt.

### 14.3 Skrzynka

Zawsze skrzynka, nigdy ciche nadpisanie:

- sprzedaż i pozycje;
- zakup i pozycje;
- ceny i wyceny;
- status egzemplarza;
- ruchy magazynowe.

Notatka albo opis: można pokazać obie wersje. Zdjęcie o innym hashu: zostają oba.

Usunięcie kontra edycja: grób + skrzynka. Historia sprzedaży zostaje.

### 14.4 Protokół — szkic

1. mDNS: usługa `_brickstock._tcp`.
2. Para: kod jednorazowy, potwierdzenie na obu ekranach.
3. TLS z certyfikatem albo kluczem przypiętym przy parowaniu.
4. Uwierzytelnienie: `profile_id` + sekret pary w Keychain. Token w URL jak BrickAir nie wystarcza.
5. Wymiana wektora rewizji.
6. Paczka zmian + brakujące zdjęcia.
7. Zapis lokalny w transakcji. Zerwanie: lokalny stan bez zmian albo z zapisanym kursorem partii.
8. Konflikty do skrzynki. Reszta może wejść.

Sekrety API i hasło profilu nie wchodzą do paczki.

### 14.5 Przygotowanie bez sieci

Zanim powstanie gniazdo:

- `device_id` przy pierwszym starcie;
- kolumny `sync_id`/`rev`/… gdy kontrakt je doda;
- tabela lokalnej skrzynki konfliktów może poczekać;
- UI ustawień pokazuje „Synchronizacja niedostępna w tej wersji”.

---

## 15. Plan testów

### 15.1 Logika biznesowa

- `realized_result` na wektorach z `crates/domain` (w tym strata i overflow);
- `next_instance_number`: start `001`, luka w numeracji, limit 999, SKU figurki;
- `allocate_extra_grosze`: `[20000, 20000, 5000] + 1500 → [667, 667, 166]`; same zera;
- `unrealized_spread` osobno od wyniku sprzedaży;
- walidacja SKU, nazwy, roku, wanted_qty.

### 15.2 SQLite i migracje

- świeża baza iOS dochodzi do tej samej `schema_version` co Desktop;
- migracja 1→N na kopii prawdziwego `warehouse.sqlite` (**kopia, nie oryginał**);
- CHECK statusu odrzuca nieznaną wartość;
- po dodaniu `MISSING` stare wiersze zostają;
- FK i WAL włączone.

### 15.3 Profile

- dwa profile nie widzą nawzajem danych;
- profil bez hasła otwiera się bez pytania w trybie 1;
- złe hasło nie otwiera;
- usunięcie profilu nie rusza innego pliku;
- Desktop: istniejący `warehouse.sqlite` zostaje bazą `Domyślny`.

### 15.4 Bezpieczeństwo

- tryb 2 bez hasła nie udaje Face ID;
- tło zasłania dane;
- Keychain nie trafia do paczki sync;
- zły klucz nie odszyfruje klienta;
- reset magazynu wymaga hasła kasowania, nie hasła profilu.

### 15.5 Skaner

- QR `LW:75301.001:75301`;
- Code 39 `75301.001`;
- nieznany kod → ręczne szukanie;
- wiele sztuk tego samego SKU → lista;
- brak aparatu → komunikat;
- inwentaryzacja oznacza `found`.

Test na urządzeniu. Symulator nie zastąpi aparatu.

### 15.6 Inwentaryzacja

- otwarta sesja nie zmienia statusu;
- `unchecked` nie staje się brakiem;
- zatwierdzony brak: jeden `ADJUSTMENT`, status `MISSING`, wiersz zostaje;
- `sale_items` nietknięte;
- nadwyżka nie tworzy `purchases`;
- `SOLD` poza listą;
- druga sesja na ten sam zakres dostaje błąd;
- przerwanie i wznowienie.

### 15.7 Finanse

- sprzedaż dwóch sztuk: przychód = suma cen, bez dubla;
- cofnięta sprzedaż wypada z wyniku;
- brak wyceny nie jest zerem zysku w szacunku — **WYMAGA WERYFIKACJI** czy Desktop wstawia 0 z `DEFAULT 0` i jak UI to pokazuje;
- filtr `PART` nie miesza zestawów;
- okres nie łapie sprzedaży spoza zakresu;
- szacunek nie wchodzi do wyniku;
- raport i księgowość nie sumują się nawzajem.

### 15.8 Import i eksport

- te same pliki wzorcowe KlockoRadar, Rebrickable, BrickLink;
- ponowny import tego samego hasha;
- wiersz błędny nie przerywa raportu;
- eksport iOS → import Desktop i odwrotnie, na kopii.

### 15.9 Synchronizacja (gdy powstanie)

- dwa pliki SQLite;
- sprzedaż zmieniona po obu stronach → skrzynka;
- cofnięty zegar nie wygrywa;
- usunięcie kontra edycja nie kasuje historii sprzedaży;
- zdjęcie o tym samym hashu nie jedzie drugi raz;
- `account.*` nie wychodzi w paczce.

### 15.10 UI iPhone i iPad

- VoiceOver na pulpicie, skanerze, zapisie sprzedaży;
- Dynamic Type nie chowa przycisku zapisu;
- iPhone: tab skanera;
- iPad: split kolekcji i inwentaryzacji;
- rotacja iPad;
- pusty stan i błąd zapisu.

### 15.11 Zgodność Desktop–iOS

Katalog `testdata/contract/`:

- `vectors/money.json`
- `vectors/instance.json`
- `vectors/allocate_extra.json`
- `ops/receipt_three_sets.json`
- `ops/sale_two_items.json`
- `ops/sale_undo.json`
- `ops/dashboard_after_ops.json`
- pliki importu

Ta sama operacja na obu silnikach. Porównanie: statusy, kwoty groszowe, numery egzemplarzy, sumy pulpitu. Lokalne `id` mogą się różnić. `sync_id` po migracji tożsamości też porównujemy tylko po eksporcie, nie po surowym `id`.

---

## 16. Ryzyka i ograniczenia

| Ryzyko | Skutek | Ograniczenie |
|---|---|---|
| Brak Maca / Xcode na tej maszynie | brak builda iOS | implementacja tylko na Macu |
| CHECK bez `MISSING` | inwentaryzacja nie zapisze braku | migracja obu aplikacji przed kodem zatwierdzenia |
| Model bez ilości części | `PART` = egzemplarze | nie wprowadzać kubełka ilości w iOS osobno |
| `allocated_extra` poza wynikiem | iOS może „poprawić” sumę i rozjechać Desktop | kontrakt powtarza obecne SQL |
| Podwójne liczenie księgi i sprzedaży | fałszywy przychód | jedno źródło na kafelek |
| WZ z dwóch urządzeń | zderzenie numerów | decyzja przed sync |
| Klienci AES | kopia nieczytelna bez klucza | wspólny format `lw1.` |
| Zdjęcia blob vs plik | puchnąca baza telefonu | decyzja w kontrakcie |
| FFI Rust | koszt builda większy niż zysk | Swift + testy zgodności |
| Sync po `id` | sklejenie kolekcji | zakaz w kontrakcie |
| Cichy LWW po dacie | utrata sprzedaży | `rev` + skrzynka |
| BrickAir jako sync | brak rewizji, HTTP bez TLS | zostaje skanerem |
| Face ID bez hasła | fałszywe poczucie blokady | tryb 2 wymaga hasła |
| Profile Desktop niezacommitowane | rozjazd z `main` | **WYMAGA WERYFIKACJI** gałęzi |
| Test schematu oczekuje 17 | fałszywy czerwony CI | poprawić przy pracy Desktop, nie w tym zadaniu |
| App Store IAP napiwek | odrzucenie albo wymóg IAP | weryfikacja przed publikacją |
| DSA trader UE | brak sprzedaży w UE | konto developera |
| Szyfrowanie bazy tylko na iOS | Desktop zostaje otwarty | wspólna decyzja |

Ograniczenie twarde: ten etap nie zmienia kodu. Każda migracja poniżej jest propozycją.

Niespójność AUDIT vs dysk: audyt 0.1.6 mówi, że profili nie ma. Drzewo robocze ma `profiles.rs` i `ProfileGate`. Dokument iOS opisuje dysk.

---

## 17. Plan równoległej implementacji

Dwa tory. Wspólny kontrakt jest bramką.

### TOR A — Desktop

1. Dokończyć i ustabilizować profile (już w drzewie).
2. Finanse okresowe na istniejących kolumnach.
3. Inwentaryzacja + `MISSING`.
4. Kolumny tożsamości sync, bez sieci.
5. Raporty bez scalania z księgowością.

### TOR B — iOS

1. Projekt Xcode na Macu, pusta aplikacja, profil, SQLite schematu kontraktu.
2. Katalog, magazyn, lokalizacje.
3. Przyjęcia i sprzedaż.
4. Pulpit, finanse, raporty, życzenia.
5. Skaner.
6. Inwentaryzacja.
7. Import/eksport.
8. Face ID, kopie.
9. Księgowość później.

### Wspólne, zanim tory się rozjadą

- kontrakt v1: schemat 20 + definicje liczb;
- grosze, `SKU.NNN`, statusy, `parse_scan`;
- wektory testowe;
- decyzja `MISSING` i tabel inwentaryzacji;
- decyzja zdjęć blob/plik;
- decyzja formatu znacznika czasu.

### Co może iść równolegle

| Praca | Warunek startu |
|---|---|
| UI SwiftUI na atrapach | kontrakt nazw encji |
| Profile iOS | kontrakt `profiles.json` / UUID |
| Skaner aparatu | `parse_scan` zamrożony |
| Finanse Desktop | nic z iOS |
| Inwentaryzacja Desktop | uzgodniony CHECK `MISSING` |
| Szkielet iOS SQLite | schemat kontraktu v1 |
| Sync sieciowy | **zakaz** przed stabilnym `sync_id` i `rev` |

### Czego nie robić równolegle bez uzgodnienia

- iOS zapisuje `MISSING`, Desktop jeszcze nie;
- iOS liczy koszt stanu z `allocated_extra`, Desktop bez;
- iOS nadaje inny format WZ;
- sync przed migracją tożsamości.

---

## 18. Wymagania środowiskowe Apple

| Wymaganie | Stan |
|---|---|
| Mac z macOS obsługiwanym przez Xcode 26 | brak na maszynie analizy |
| Xcode 26+ | brak |
| SDK iOS 26 | brak |
| Konto Apple Developer | **WYMAGA WERYFIKACJI** |
| Urządzenie iPhone z aparatem | potrzebne do testu skanera |
| iPad | potrzebny do testu split view |
| Face ID / kod | potrzebne do trybu 2 |
| App Store Connect | dopiero przy publikacji |

Rekomendowany deployment target: iOS 17 albo nowszy, żeby Data Scanner i Swift Charts były dostępne bez zapasowych ścieżek na iOS 15. Zapas AVFoundation i tak zostaje dla urządzeń bez Neural Engine. **WYMAGA WERYFIKACJI** listy urządzeń właściciela.

Uprawnienia Info.plist:

- `NSCameraUsageDescription`
- `NSFaceIDUsageDescription`
- `NSPhotoLibraryUsageDescription` jeśli galeria
- lokalna sieć: `NSLocalNetworkUsageDescription` i Bonjour, dopiero przy sync

Prywatność: dane kolekcji zostają na urządzeniu. Brak trackingu. Brak reklam.

Monetyzacja: aplikacja bezpłatna, bez reklam, bez subskrypcji, bez odblokowywania funkcji. Napiwek IAP tylko po sprawdzeniu wytycznych. Desktop dziś: Buy Me a Coffee, nie Ko-fi.

Dystrybucja poza App Store (TestFlight) i tak wymaga Maca i konta.

Linux nie podpisze IPA.

---

## 19. Kolejność realizacji

1. Zamrozić kontrakt danych v1 z tego dokumentu (schemat 20, definicje liczb, skan, pieniądze).
2. Dodać wektory testowe po stronie Desktop (`cargo test` + pliki JSON). Bez iOS.
3. Uzgodnić migracje wspólne: `MISSING`, inwentaryzacja, potem `sync_id`. Nie uruchamiać ich w ciemno.
4. Desktop: dokończyć profile, jeśli jeszcze nie są na gałęzi głównej.
5. Desktop: inwentaryzacja.
6. Mac: utworzyć `BrickStock-iOS`, szkielet, migrator, profile.
7. iOS: katalog i magazyn, zgodność odczytu kopii bazy. **Kopia.**
8. iOS: przyjęcia i sprzedaż, test zgodności kwot.
9. iOS: pulpit, finanse, raporty, życzenia.
10. iOS: skaner na urządzeniu.
11. iOS: inwentaryzacja.
12. iOS: import/eksport.
13. Face ID i kopie.
14. Dopiero potem protokół sync.
15. Księgowość iOS na końcu.
16. Napiwek i App Store na samym końcu, po weryfikacji wytycznych.

Szacunek dla jednej osoby, rząd wielkości, nie termin:

| Krok | Czas |
|---|---|
| Kontrakt + wektory | 3–5 dni |
| Inwentaryzacja Desktop | 2–3 tygodnie |
| Szkielet iOS + odczyt | 1–2 tygodnie |
| Magazyn i handel iOS | 3–5 tygodni |
| Skaner + inwentaryzacja iOS | 2–3 tygodnie |
| Import + Face ID | 1–2 tygodnie |
| Sync | 3–5 tygodni |

---

## 20. Pierwsze zadania do implementacji

Żadne z nich nie startuje w tym etapie. To lista na kolejne prompty.

1. Zapisać `docs/BRICKSTOCK_DATA_CONTRACT.md` v1: tabele 001–020, enumy, grosze, daty, `parse_scan`, definicje sum z `reports.rs`.
2. Dodać wektory JSON zgodności i test Rust czytający te wektory.
3. Spisać decyzje otwarte: blob zdjęć, format czasu, WZ na dwóch urządzeniach, typ ruchu przy zmianie statusu z telefonu.
4. Zaprojektować migrację `MISSING` + `stocktakes` jako SQL w kontrakcie, bez uruchamiania.
5. Na Macu: nowy projekt Xcode `BrickStock-iOS`, iOS 17+, SwiftUI, bez logiki kolekcji.
6. iOS: migrator schematu v1 na pustym pliku, test wersji.
7. iOS: lista profili i otwarcie pustej bazy.
8. iOS: odczyt produktów i egzemplarzy z **kopii** bazy Desktop.
9. Test zgodności: ta sama kopia, te same sumy pulpitu na Desktop i iOS.
10. Dopiero potem zapis przyjęcia i sprzedaży na iOS.

---

## Rekomendowana kolejność promptów dla Cursora

1. „Zapisz kontrakt danych BrickStock v1 z `BRICKSTOCK_IOS_ARCHITECTURE_PLAN.md`. Nie zmieniaj schematu i nie uruchamiaj migracji.”
2. „Dodaj wektory testowe zgodności groszy, numerów egzemplarzy i alokacji dostawy. Podłącz je pod `cargo test`. Nie ruszaj UI.”
3. „Wypisz decyzje otwarte z planu iOS i zaproponuj jedną rekomendację na każdą. Bez kodu.”
4. „Zaprojektuj SQL migracji `MISSING` i tabel inwentaryzacji. Plików migracji nie dodawaj, dopóki nie zatwierdzę.”
5. „Na Macu utwórz projekt Xcode BrickStock-iOS: szkielet SwiftUI, bez funkcji kolekcji.”
6. „iOS: migrator schematu zgodny z kontraktem v1 i test pustej bazy.”
7. „iOS: profile lokalne i otwarcie SQLite.”
8. „iOS: odczyt katalogu i magazynu z kopii bazy Desktop. Porównaj sumy pulpitu.”
9. „iOS: przyjęcie i sprzedaż. Test zgodności `result_grosze` z Desktop.”
10. „iOS: pulpit, finanse, raporty, lista życzeń.”
11. „iOS: natywny skaner i parser `LW:` / Code 39.”
12. „Desktop i iOS: inwentaryzacja według kontraktu, po migracji `MISSING`.”
13. „iOS: import i eksport CSV/XML przez Document Picker.”
14. „iOS: Face ID, Keychain, kopie zapasowe.”
15. „Dopiero po stabilnym `sync_id`: projekt implementacji sync Wi-Fi. Nadal bez chmury.”

---

## Aneks A. Mapa funkcji Desktop → iOS

| Funkcja Desktop | iOS pierwsze wydanie | Uwaga |
|---|---|---|
| Pulpit | tak | te same sumy |
| Katalog i typy | tak | |
| Magazyn egzemplarzy | tak | |
| Lokalizacje STOCK/PROMO | tak | |
| Przyjęcia | tak | |
| Sprzedaż, WZ, korekta, cofnięcie | tak | numeracja WZ do uzgodnienia przy sync |
| Klienci szyfrowani | tak | ten sam `lw1.` |
| Lista życzeń | tak | bez priorytetu, bo kolumny nie ma |
| Wycena | tak | |
| Raporty | tak | osobno od księgowości |
| Historia ruchów | tak | |
| Import/eksport CSV/XML | tak | po testach plików wzorcowych |
| Kopie SQLite | tak | |
| Profile | tak | |
| BrickAir | nie | zostaje Desktop |
| Księgowość / PIT | później | analiza w §9.13 i §10 |
| Aktualizacje GitHub | nie | App Store |
| Inwentaryzacja | tak, po kontrakcie | Desktop też jeszcze nie ma |
| Sync | później | przygotowanie schematu |
| Face ID | tak | tylko iOS |

## Aneks B. Pliki źródłowe użyte w analizie

`package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `src-tauri/src/lib.rs`, `src-tauri/src/db/migrate.rs`, `src-tauri/migrations/001`–`020`, `src-tauri/src/db/reports.rs`, `inventory.rs`, `sales.rs`, `purchases.rs`, `receipts.rs`, `products.rs`, `product_types.rs`, `locations.rs`, `customers.rs`, `secret.rs`, `settings.rs`, `layout.rs`, `profiles.rs`, `import_csv.rs`, `exchange.rs`, `backup.rs`, `accounting.rs`, `src-tauri/src/phone.rs`, `src-tauri/src/validation/product.rs`, `location.rs`, `sale.rs`, `purchase.rs`, `crates/domain/src/*.rs`, `src/App.tsx`, `src/lib/money.ts`, `date.ts`, `productTypes.ts`, `condition.ts`, `code39.ts`, `appMeta.ts`, `src/components/ItemCodes.tsx`, `src/features/profiles/ProfileGate.tsx`.

Żywej bazy użytkownika nie otwierano. Schemat złożony z plików migracji i kodu, nie z `PRAGMA table_info` na produkcyjnym pliku. **WYMAGA WERYFIKACJI** na kopii prawdziwego `warehouse.sqlite` przed pierwszą migracją iOS.
