# BrickStock 0.1.6 — audyt i plan

Stan kodu sprawdzony 2026-12-25. Wersja w `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` i `src/lib/appMeta.ts` to **0.1.4** (`APP_RELEASE_DATE` = 2026-12-17). Ciągu `0.1.5` ani `0.1.6` w repozytorium nie ma. Ten dokument opisuje to, co jest w plikach, a osobno to, czego jeszcze nie ma.

Kod aplikacji nie był zmieniany. Nie uruchamiano migracji ani instalacji.

## 1. Obecna architektura

Dwie warstwy, jedna baza.

| Warstwa | Gdzie | Rola |
|---|---|---|
| UI | `src/` React 19 + TypeScript, Vite, Tailwind 4 | Widoki, i18n pl/en/de, wywołania `invoke` |
| Powłoka | Tauri 2, `src-tauri/src/lib.rs` | Okno, pluginy dialog / process / updater, start bazy |
| Komendy | `src-tauri/src/commands/` | Cienkie wejście Tauri |
| Usługi | `src-tauri/src/services/` | Transakcje i błędy |
| Baza | `src-tauri/src/db/` + `migrations/001`–`020` | SQLite, `rusqlite` z bundlowanym SQLite |
| Reguły wspólne | `crates/domain` | Grosze, numer egzemplarza, limity księgowe |
| Telefon | `src-tauri/src/phone.rs` | Własny HTTP na LAN, bez osobnego frameworka |

Identyfikator aplikacji: `pl.local.legowarehouse` (`tauri.conf.json`). Nazwa produktu: BrickStock. Start: `lib.rs` `run()` tworzy katalog danych, czyta `paths.json` (`db/layout.rs`), otwiera `warehouse.sqlite`, robi kopię startową.

UI nie dotyka SQL. Każdy widok ma klienta w `src/lib/*Api.ts`. Nawigacja jest w `src/App.tsx` (`NAV`).

`lib.rs` ma `#[cfg_attr(mobile, tauri::mobile_entry_point)]`. W repozytorium nie ma projektu Xcode, plików Swift ani targetu iOS. To tylko haczyk Tauri, nie aplikacja mobilna.

## 2. Pełna lista funkcji, które są w kodzie

Istniejące. Nie są planem 0.1.6.

| Funkcja | UI | Rust |
|---|---|---|
| Pulpit | `App.tsx` widok `dashboard` | `commands/reports.rs` `dashboard_stats` |
| Przyjęcia / paragony | `features/receipts/ReceiptPage.tsx` | `db/receipts.rs`, `commands/receipts.rs` |
| Magazyn egzemplarzy | `features/stock/StockPage.tsx`, `ItemDetailModal.tsx` | `db/inventory.rs` |
| Magazyny (lokalizacje) | `features/locations/LocationsPage.tsx` | `db/locations.rs` |
| Lista życzeń | `features/wishlist/WishlistPage.tsx` | `products.wanted`, `list_wishlist` |
| Sprzedaż, WZ, korekta | `features/sales/SalesPage.tsx`, `printWz.ts` | `db/sales.rs` |
| Wycena | `features/valuation/ValuationPage.tsx` | `update_market_value`, `price_history` |
| Klienci sprzedaży | `features/customers/CustomersPage.tsx` | `db/customers.rs` |
| Raporty | `features/reports/ReportsPage.tsx` | `db/reports.rs` |
| Historia ruchów | `features/history/HistoryPage.tsx` | `stock_movements` |
| Księgowość / PIT | `features/accounting/AccountingPage.tsx` | `db/accounting.rs` |
| Ustawienia, reset, API | `features/settings/SettingsPage.tsx` | `db/settings.rs`, `services/settings.rs` |
| „Profil” linków do serwisów | `features/profile/ProfilePage.tsx` | `profileLinks.ts` — to nie jest konto aplikacji |
| BrickAir (skaner LAN) | `features/phone/PhoneDialog.tsx` | `phone.rs` |
| Import/eksport | ustawienia + historia | `db/import_csv.rs`, `db/exchange.rs` |
| Kopie | ustawienia | `db/backup.rs` |
| Aktualizacje GitHub | `components/GithubUpdateDock.tsx` | plugin updater |
| Motywy, skala, języki | `lib/theme.ts`, `lib/uiScale.ts`, `i18n/` | brak |

Typy katalogu to pole `products.product_type`, nie osobna tabela kategorii. Startowo `SET` i `FIGURE` (`001_init.sql`). `009` dodaje `PART`. `017` zdejmuje CHECK i dodaje `custom_product_types`. Seria zestawu to kolumna `products.series`, nie słownik.

Zdjęcia egzemplarza: blob w `inventory_photos` (`003`). Obraz SKU: plik w katalogu katalogu, ścieżka w `products.image_path`.

Pieniądze są w groszach (`INTEGER`). Reguła jest w `crates/domain`.

## 3. Schemat bazy

Migracje: `src-tauri/src/db/migrate.rs`, pliki `src-tauri/migrations/001`–`020`. Numer ostatniej: 20 (`020_location_code.sql`).

Tabele po wszystkich migracjach (składane z plików SQL, nie z żywej bazy):

- `products` — katalog. SKU unikalne. Ceny BL/BO i minima (`006`, `008`, `018`). Flaga `wanted`, `wanted_qty`, `wanted_price_grosze`.
- `custom_product_types` — własne nazwy typów.
- `locations` — drzewo (`parent_id`), `kind` (`012`, domyślnie `STOCK`), `code` unikalny (`020`).
- `inventory_items` — egzemplarz, status `IN_STOCK` / `RESERVED` / `SOLD`, zakup, wycena, lokalizacja.
- `inventory_photos` — blob zdjęcia egzemplarza.
- `purchases`, `purchase_items` — przyjęcie. Jeden egzemplarz ma co najwyżej jedną pozycję zakupu.
- `sales`, `sale_items` — sprzedaż. `013` zdejmuje unikalność egzemplarza na pozycji, więc jedna sprzedaż może mieć wiele sztuk. Kolumny dokumentu: płatność, wysyłka, `reversed_at`, `reverse_number`, `customer_id`, `issue_number`, `customer_rating`.
- `customers` — jeden zaszyfrowany `payload` na wiersz (`011`). To kupujący, nie użytkownik aplikacji.
- `stock_movements`, `price_history`.
- `settings` i `app_settings` — pary klucz/wartość. Dwie tabele.
- `issue_counters`, `reverse_counters`, `doc_counters`.
- `activity_limits`, `accounting_sales`, `accounting_purchases`, `accounting_costs`, `accounting_docs`, `accounting_audit`, `accounting_purchase_dismissed`.
- `price_corrections` — JSON linii korekty ceny.
- `schema_migrations`.

Nie ma tabeli użytkowników, urządzeń, rewizji ani kolejki synchronizacji. W `*.sql` i `src-tauri/src` nie ma kolumn `user_id`, `profile_id` ani `owner_id`.

Import CSV/XML nie ma własnej tabeli. Historia importu to zakupy z `order_number` `IMPORT-%`, `CSV %` lub `XML %` (`db/import_csv.rs` `list_csv_imports`).

Zdjęcia katalogu nie są w SQLite. Leżą w katalogu obrazów obok bazy (`backup.rs` `catalog_images_dir`).

## 4. Audyt „użytkowników”

W 0.1.4 nie ma systemu użytkowników aplikacji. Są cztery różne rzeczy, które łatwo pomylić.

### Hasło resetu

`db/settings.rs`: klucze `reset_password`, `reset_hint_question`, `reset_hint_answer`, `reset_recovery`. Hash Argon2 (`hash_password`). Hasło ma co najmniej 8 znaków. Chroni `reset_application` w ustawieniach, nie otwarcie programu. `check_reset_password` służy do podglądu poprawności w `SettingsPage.tsx`. Komentarz w `services/settings.rs` mówi wprost, że podgląd nie ma limitu prób. Zapis i reset limit mają.

Bez hasła aplikacja działa. Hasło jest opcjonalne przy pierwszym magazynie (`FirstWarehouseGate.tsx`).

### Konta serwisów zewnętrznych

`db/settings.rs`: `account.bricklink`, `account.rebrickable`, `account.brickowl`, `account.klockoradar`. JSON jest szyfrowany AES-256-GCM (`db/secret.rs`, prefiks `lw1.`). Klucz 32 B leży w `secrets/account.key`, nie w pliku SQLite. To klucze API i, dla Rebrickable, hasło do `POST /users/_token/`. Nie logują do BrickStock.

### Profil sprzedawcy

Klucz `seller_profile`. Dane na WZ (nazwa, adres, NIP). Jeden profil na całą bazę.

### Ekran Profil

`features/profile/ProfilePage.tsx` otwiera strony BrickLink / Rebrickable / BrickOwl / KlockoRadar. Nie przełącza danych magazynu.

### Czego nie ma

- tworzenia użytkowników aplikacji,
- identyfikatora użytkownika przy zestawie, egzemplarzu, sprzedaży,
- separacji danych między osobami,
- ekranu logowania i wylogowania,
- przełączania profili,
- Face ID.

Jedna baza to jedna kolekcja. Reset kasuje produkty, stany, paragony, sprzedaże i magazyny (`settings.passwordResetHint`).

Ten model **nie nadaje się** do synchronizacji wielu osób ani wielu urządzeń bez zmian. Nadaje się jako opcjonalna blokada kasowania na jednym komputerze.

## 5. Skanowanie HTTP (BrickAir)

Jest w `src-tauri/src/phone.rs`. UI: `src/features/phone/PhoneDialog.tsx`, `src/lib/phoneApi.ts`, `src/lib/phoneSaleCode.ts`.

Fakty z tego pliku:

- Jeden port HTTP z zakresu 8741–8746, bind `0.0.0.0`.
- Adres `http://{ipv4}:{port}/?t={token}`. Token to losowy hex (`new_token`).
- W tym pliku nie ma TLS, `rustls` ani `rcgen` w zależnościach `Cargo.toml` (jest tylko `reqwest` z `rustls-tls` do zapytań wychodzących).
- Token jest w query. Każde żądanie bez niego dostaje 403 (`dispatch`).
- `GET /` strona skanera, `GET /jsQR.js` dekoder w przeglądarce.
- `POST /find` — tekst kodu, odczyt egzemplarza (`inventory::find_phone_hit`).
- `POST /photo` — blob do zdjęcia egzemplarza, limit body 8 MB.
- `POST /status` — `IN_STOCK` albo `RESERVED`.
- `POST /sell` — klient i cena, tworzy sprzedaż.
- `POST /sale-code` — sam tekst kodu, zdarzenie Tauri `phone-sale-code`. Desktop dopisuje sztukę do formularza sprzedaży (`phoneSaleCode.ts`, `SalesPage.tsx`).

To nie jest aplikacja w telefonie. To strona w przeglądarce w tej samej sieci. Zapis idzie do bazy desktopu. Telefon nie ma własnej bazy.

Zostawić. Nie usuwać. Do przyszłej synchronizacji nadaje się pomysł: wykrycie adresu LAN, jednorazowy token, osobne połączenie SQLite, zdarzenie do UI. Same endpointy skanera nie są protokołem synchronizacji. Nie przenoszą pełnej kolekcji, nie mają rewizji, nie synchronizują zdjęć katalogu jako zbioru.

Natywna aplikacja iOS może zastąpić skaner jako główny sposób użycia aparatu. BrickAir zostaje, dopóki ktoś nie ma aplikacji albo jest poza parą urządzeń.

## 6. Plan profili i logowania

Plan. Tego kodu nie ma.

Rozdzielić trzy rzeczy:

1. **Profil lokalny** — osoba przy tej instalacji. Własna baza albo własny plik SQLite. Bez internetu.
2. **Hasło profilu** — opcjonalne. Rozszerzyć obecny Argon2 z `db/settings.rs`, ale przenieść je z „hasła resetu całej aplikacji” na „hasło tego profilu”. Reset magazynu zostaje osobną operacją.
3. **Konto serwisu** — bez zmian znaczenia. Nadal klucz API, nie login BrickStock.

Proponowany zakres na desktopie, bez serwera:

- katalog profili obok `paths.json` (na przykład `profiles.json` w katalogu konfiguracji), każdy profil wskazuje własny `warehouse.sqlite` i własny `secrets/`;
- ekran wyboru przy starcie, jeśli profili jest więcej niż jeden;
- bez hasła profil otwiera się od razu;
- z hasłem: ekran hasła, opcjonalny znacznik „otwieraj bez pytania na tym komputerze” trzymany w kluczach systemu (na Linuxie sekret sesji, nie w SQLite);
- wylogowanie wraca do wyboru profilu i zamyka połączenie;
- dodanie profilu tworzy pustą bazę i przechodzi przez istniejący `FirstWarehouseGate.tsx`.

Face ID dotyczy tylko iOS. Nie da się go przenieść na desktop. Na iOS hasło profilu (jeśli jest) trzymać w Keychain, a Face ID odblokowuje ten wpis Keychain. Brak hasła = brak Face ID, profil otwiera się lokalnie. To nie jest konto Apple ID aplikacji.

Obecne hasło resetu nie jest logowaniem. Nie używać go jako hasła profilu bez migracji znaczenia, bo dziś ktoś ustawia je tylko po to, żeby nie skasować magazynu przypadkiem.

## 7. Architektura iOS

Plan. W repozytorium nie ma Swift.

Aplikacja SwiftUI, osobny target, własny plik SQLite w kontenerze aplikacji. Ten sam schemat co desktop po uzgodnieniu identyfikatorów (punkt 8). Działa bez sieci.

Ekrany, nie kopia sidebara desktopu:

- iPhone: taby Kolekcja, Szukaj, Skaner, Lista życzeń, Więcej.
- iPad: sidebar z tymi samymi sekcjami, szersze listy.
- Kolekcja: zestawy, minifigurki, części jako filtr typu (`product_type`), nie trzy aplikacje.
- Lokalizacje: lista z `code` i nazwą (`locationLabel`).
- Skaner: `DataScannerViewController` albo AVFoundation. Ten sam tekst kodu co `parse_scan` w `phone.rs` (`LW:numer:sku` i sam numer).
- Zdjęcie egzemplarza i zdjęcie SKU.
- Import/eksport: te same pliki co `db/exchange.rs` i `db/import_csv.rs` (CSV Rebrickable, XML BrickLink, CSV KlockoRadar). Na iOS przez document picker.
- Ustawienia: język, waluta, profil, synchronizacja, napiwek.
- Profile: jak w punkcie 6.

Nie kopiować księgowości PIT i modułu działalności nieewidencjonowanej do pierwszej wersji iOS, chyba że ma być „ta sama funkcja” od dnia pierwszego. Dziś to duży, polski moduł (`db/accounting.rs`). W raporcie jest w etapie późniejszym.

## 8. Synchronizacja

Plan. Kodu nie ma.

Każde urządzenie ma własny SQLite. Sync jest dogrywką, nie wspólną bazą.

Sieć na start: Wi-Fi, bez konta i bez serwera. Desktop ogłasza usługę (mDNS, nazwa w stylu BrickStock). iOS ją znajduje. Para urządzeń wymienia jednorazowy kod (można oprzeć się na pomyśle tokenu z `phone.rs`, ale kanał musi być szyfrowany — obecny HTTP z tokenem w URL nie wystarcza). Później ten sam protokół może iść przez relay w internecie. Relay nie jest w 0.1.6 i nie trzyma haseł.

Identyfikacja:

- urządzenie: UUID zapisany lokalnie przy pierwszym uruchomieniu;
- profil: UUID profilu, ten sam na urządzeniach, które ten profil synchronizują;
- rekord: UUID obok dzisiejszego `INTEGER PRIMARY KEY`. Samo `id` SQLite jest lokalne i nie może być kluczem sync.

Każdy synchronizowany wiersz dostaje `sync_id`, `updated_at`, `updated_by` (urządzenie), `deleted_at` (grób przy kasowaniu). Dotyczy produktów, egzemplarzy, lokalizacji, zakupów, sprzedaży, klientów, ruchów, listy życzeń. Zdjęcia: skrót treści + plik. Blob z `inventory_photos` i pliki katalogu idą osobnym strumieniem, po skrócie, żeby nie wozić dwa razy tego samego.

Automatycznie: gdy oba urządzenia są w tej samej sieci i para jest zapisana, co kilka minut i przy powrocie aplikacji. Ręcznie: przycisk „Synchronizuj teraz”. Zerwanie łącza: przerwać paczkę, zostawić lokalny stan, wznowić od ostatniej zaakceptowanej rewizji. Nie ma transakcji rozpiętej na dwa urządzenia.

Konflikt, gdy oba urządzenia zmienią ten sam `sync_id` zanim zobaczą zmianę drugiego:

- domyślnie wygrywa późniejszy `updated_at`, przy remisie wyższe `device_id` (stała, nudna reguła);
- pola pieniężne (cena zakupu, cena sprzedaży, wynik) nie są cicho nadpisywane: obie wersje lądują w lokalnej skrzynce „do rozstrzygnięcia”;
- usunięcie kontra edycja: zostaje grób, edycja jest w skrzynce;
- zdjęcie o innym skrócie przy tym samym egzemplarzu: zostają oba, użytkownik może skasować.

Profile: synchronizuje się wybrany profil, nie cały dysk. Dwa profile to dwa pliki bazy i dwa kanały. Urządzenie może mieć kilka profili, ale para jest „ten profil na tym urządzeniu”.

Obecne `AUTOINCREMENT` i brak `updated_at` na części tabel (na przykład `sale_items` nie ma własnego czasu) trzeba rozszerzyć migracją, zanim poleci pierwsza paczka. To jest zmiana schematu. Nie robić jej w tym zadaniu.

## 9. Współdzielenie kodu

Da się współdzielić mało, i to świadomie.

| Dziś | Czy na iOS |
|---|---|
| `crates/domain` | Tak. Czysty Rust: grosze, numer egzemplarza, limity. Da się zbudować jako statyczna biblioteka i podpiąć przez cienki FFI. FFI w repozytorium nie ma. |
| `src-tauri/src/db` | Nie w całości. Jest splecione z `rusqlite`, ścieżkami Tauri i komendami. |
| `phone.rs` | Zostaje na desktopie. iOS nie powinien tego serwować. Wspólna jest tylko gramatyka kodu `parse_scan`. |
| React | Nie. iOS ma być SwiftUI. |

Najmniejszy wspólny rdzeń na później: schemat migracji opisany raz (teraz SQL jest tylko w `migrations/`) oraz reguły z `crates/domain`. Resztę iOS może czytać i pisać sama, jeśli protokół sync i UUID są uzgodnione. Przepisywanie całego `db/` do biblioteki współdzielonej przed pierwszym ekranem iOS jest za duże.

## 10. Do przebudowy, zanim powstanie sync

Nie robić tego teraz. Lista prac.

- Dodać `sync_id` i czasy zmian. Pliki: nowa migracja po `020`, potem `db/products.rs`, `db/inventory.rs`, `db/locations.rs`, `db/sales.rs`, `db/purchases.rs`, `db/customers.rs`.
- Profile jako osobne pliki bazy. Dziś `db/layout.rs` trzyma jedną ścieżkę `warehouse.sqlite`.
- Hasło resetu rozdzielić od hasła profilu. `db/settings.rs` `set_reset_password`.
- Kanał telefonu: jeśli ma zostać obok sync, nie mieszać tokenu skanera z kluczem pary urządzeń. `phone.rs` `dispatch`.
- Księgowość zakłada jedną sprzedaż = jeden wiersz księgowy (`accounting.rs` `on_sale_created`). Wiele sztuk na sprzedaży już jest w `sale_items`. Przy sync trzeba ustalić, czy księga jedzie z kolekcją. Na start: księga zostaje lokalna na desktopie i nie wchodzi do pierwszej paczki iOS.

## 11. Zostawić

- Tauri + React na desktopie.
- SQLite i grosze.
- Migracje 001–020. Nie przepisywać ich.
- BrickAir (`phone.rs`) do czasu, aż natywny skaner działa u tej samej osoby.
- Szyfrowanie klientów i kluczy API (`db/secret.rs`).
- Import/eksport BrickLink, Rebrickable, KlockoRadar.
- Kopie lokalne (`db/backup.rs`, startowa kopia, domyślnie 5 sztuk: `BACKUP_KEEP_DEFAULT`).
- i18n pl/en/de.
- Identyfikator `pl.local.legowarehouse`. Zmiana katalogu danych gubi istniejącą bazę.

## 12. Można usunąć później, nie teraz

- Ekran Profil jako samą listę linków (`ProfilePage.tsx`), gdy powstanie prawdziwy wybór profilu. Linki do serwisów przenieść do ustawień, nie kasować ich.
- Hasło trzymane kiedyś jawnie. Migracja `009` już czyści `reset_password_plain`. Klucz w kodzie został (`RESET_PASSWORD_PLAIN_KEY`). Usunięcie klucza to porządki, nie funkcja.
- Nic z BrickAir, dopóki iOS nie pokryje skanowania u właściciela.

Nie ma martwego modułu, który wolno skasować bez osobnej decyzji.

## 13. Ryzyka

- Jedna baza bez właściciela. Sync „wrzuć wszystko” pomiesza dwie kolekcje, jeśli ktoś potraktuje dzisiejsze `id` jako globalne.
- HTTP BrickAir: token w URL, brak TLS w obecnym `phone.rs`. W LAN widać kody, zdjęcia i sprzedaż. Nie używać tego samego kanału do pełnej bazy.
- `check_reset_password` bez limitu prób (`services/settings.rs`). Argon2 spowalnia, ale nie jest to logowanie.
- Klucz `account.key` obok maszyny. Kopia samej bazy bez tego klucza nie otwiera klientów ani kont API. Sync musi przewieźć albo klucz profilu, albo świadomie nie wozić sekretów API. Bezpieczniej nie synchronizować `account.*` i hasła profilu automatycznie. Każde urządzenie łączy serwisy samo.
- Zdjęcia blob w SQLite puchną przy pełnej kopii. Sync po skrócie jest konieczny.
- Konflikt cen bez skrzynki nadpisze zakup lub sprzedaż. To jest utrata pieniędzy, nie kosmetyka.
- iOS App Store: napiwek IAP nie może odblokowywać funkcji. Aktualne wytyczne Apple trzeba sprawdzić w dniu wdrożenia. Ten raport nie jest opinią prawną.
- Desktop dziś linkuje wsparcie na `https://buymeacoffee.com/lego.warehouse` (`src/lib/appMeta.ts` `DONATE_URL`), nie na Ko-fi. Ko-fi jest życzeniem 0.1.6, nie stanem kodu.

## 14. Kolejność 0.1.6

1. Domknąć i oznaczyć wersję, która naprawdę jest w drzewie (teraz pliki mówią 0.1.4).
2. Spisać kontrakt kodu kreskowego (`parse_scan`) i listę tabel, które wchodzą do sync. Bez kodu sieci.
3. Migracja identyfikatorów (`sync_id`, czasy, groby) na desktopie. Jedna kolekcja, nadal bez iOS.
4. Profile lokalne na desktopie: osobny plik bazy, wybór, opcjonalne hasło. Reset magazynu zostaje przy haśle resetu albo przy haśle profilu — wybrać jedno i opisać w UI.
5. Szkielet iOS: kolekcja, skaner, jedna lokalna baza, bez sync.
6. Para LAN + ręczny „Synchronizuj teraz” dla jednego profilu, bez zdjęć.
7. Zdjęcia po skrócie, potem sync automatyczny.
8. Skrzynka konfliktów cen.
9. Reszta funkcji iOS (życzenia, import, ustawienia).
10. Księgowość na iOS albo świadoma decyzja, że zostaje tylko na desktopie.
11. Napiwek: Ko-fi na desktopie, IAP na iOS. Osobno, na końcu.

BrickAir nie wypada z tej listy jako krok do skasowania.

## 15. Etapy pracy

Szacunek rzędu wielkości dla jednej osoby, która zna to repozytorium. Nie jest to harmonogram.

| Etap | Co | Rząd |
|---|---|---|
| A | Kontrakt danych i migracja `sync_id` na desktopie, testy istniejących ścieżek sprzedaży i importu | 1–2 tygodnie |
| B | Profile lokalne na desktopie, bez zmian kolekcji wewnątrz jednej bazy | 1–2 tygodnie |
| C | iOS: lista, detal, skaner, lokalna baza | 3–5 tygodni |
| D | Para Wi-Fi, sync ręczny, konflikty cen, zdjęcia | 3–5 tygodni |
| E | Sync automatyczny, import/eksport na iOS, napiwki | 2–3 tygodnie |

Etapy C i D zależą od A. B może iść równolegle z C tylko jeśli profil na iOS od początku ma UUID.

## Poza zakresem

Nie projektowano serwera logowania, konta internetowego, subskrypcji, reklam ani płatnego odblokowania funkcji. Napiwek nie otwiera funkcji. Relay internetowy jest tylko zostawionym miejscem w protokole, nie pracą 0.1.6.
