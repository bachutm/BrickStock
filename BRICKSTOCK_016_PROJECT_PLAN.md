# BrickStock 0.1.6 — projekt zmian

Dokument projektowy. Kod, migracje, zależności i konfiguracja nie były zmieniane.

Podstawa: pliki w repozytorium na 2026-12-25 oraz `AUDIT_BRICKSTOCK_016.md`. Nic z poniższych propozycji nie jest zaimplementowane. Gdzie są dwa sensowne wyjścia, oba są opisane.

## 1. Podsumowanie obecnej architektury

Desktop to Tauri 2 + React/TypeScript + Rust + jeden plik SQLite.

- UI: `src/`, nawigacja w `src/App.tsx`.
- Wejście: `src-tauri/src/lib.rs`, komendy w `src-tauri/src/commands/`.
- Dane: `src-tauri/src/db/`, migracje `001`–`020` w `src-tauri/src/db/migrate.rs`.
- Reguły pieniędzy i numerów: `crates/domain`.
- Jedna ścieżka bazy: `db/layout.rs` → zwykle `warehouse.sqlite`.
- BrickAir: `src-tauri/src/phone.rs`, HTTP, porty 8741–8746, token w adresie. To skaner przeglądarki, nie aplikacja i nie synchronizacja.
- Projektu Swift, Xcode ani targetu iOS w repozytorium nie ma. `mobile_entry_point` w `lib.rs` niczego nie uruchamia.

Kolekcja jest jedna na instalację. Nie ma `user_id` ani `profile_id`.

## 2. Docelowa architektura

Dwie osobne aplikacje, dwa osobne pliki SQLite, ten sam profil tylko wtedy, gdy użytkownik świadomie sparuje urządzenia.

| | Desktop | Mobile |
|---|---|---|
| Dziś | Tauri, React, Rust | nie istnieje |
| Zostaje | ten sam stos | — |
| Dojście | profile nad obecną bazą | SwiftUI, własny SQLite |
| Wspólne | schemat profilu, UUID rekordów, protokół sync | to samo |
| Nie wspólne | ekrany React, PIT, BrickAir | SwiftUI, Face ID, Keychain |

`crates/domain` (grosze, numer egzemplarza) może zostać biblioteką Rust i na iOS wejść przez FFI. FFI dziś nie ma. Reszty `src-tauri/src/db/` nie wynosić do iOS hurtem: jest związana z komendami Tauri.

BrickAir zostaje na desktopie do czasu, aż skaner w aplikacji iOS działa u właściciela. Nie jest protokołem sync.

## 3. Profile i logowanie

### Co jest dziś

Hasło w `db/settings.rs` (`reset_password`, Argon2, minimum 8 znaków) chroni kasowanie magazynu (`reset_application` w ustawieniach). Nie otwiera aplikacji. Konta BrickLink / Rebrickable / BrickOwl / KlockoRadar (`account.*`, szyfrowane w `db/secret.rs`) to klucze API. `seller_profile` to dane na WZ. `ProfilePage.tsx` otwiera strony tych serwisów. Żadne z tego nie jest profilem kolekcji.

### Docelowy model

Profil = jedna osoba + jedna kolekcja + jej ustawienia.

- Wiele profili na jednym komputerze lub telefonie: osobny plik SQLite i osobny katalog sekretów na profil.
- Jedna osoba na komputerze i telefonie: ten sam `profile_id` (UUID) po sparowaniu, nie współdzielony plik.
- Hasło profilu jest opcjonalne.
- Brak hasła: profil otwiera się od razu.
- Brak konta internetowego.

Desktop, zgodnie z wymaganiem: przy każdym starcie ekran wyboru profilu, także gdy profil jest jeden. Hasło pyta się tylko wtedy, gdy dany profil je ma.

iOS, dwa tryby zapisane w ustawieniach urządzenia (nie w synchronizowanej kolekcji):

1. Zawsze lista profili. Hasło tylko jeśli profil je ma.
2. Przy każdym wejściu w aplikację: hasło albo Face ID. Face ID otwiera wpis Keychain z hasłem tego profilu. Profil bez hasła w tym trybie nie ma czego chronić Face ID — aplikacja ma to powiedzieć i zaproponować ustawienie hasła albo powrót do trybu 1.

### Gdzie trzymać sekret

- Desktop: hash Argon2 w ustawieniach profilu, tak jak dziś `hash_password` w `db/settings.rs`. Nie trzymać hasła jawnie. Opcja „nie pytaj na tym komputerze” to sekret systemu (keyring), nie kolumna w SQLite.
- iOS: hash nie wystarcza do Face ID. Hasło profilu, jeśli jest, leży w Keychain (ThisDeviceOnly). Face ID / kod urządzenia odblokowuje ten wpis. SQLite dostaje tylko wynik „otwarte”.
- Klucze API serwisów zostają w `secrets/account.key` tego profilu (`db/secret.rs`). Nie jadą w synchronizacji kolekcji. Każde urządzenie łączy serwis samo.
- Hasło resetu magazynu nie staje się hasłem logowania. Zostaje osobną operacją kasowania wewnątrz już otwartego profilu.

### Migracja obecnej kolekcji

Wariant zalecany: pierwsza instalacja z już istniejącym `warehouse.sqlite` dostaje jeden profil „Domyślny”. Plik bazy się nie przepisuje. `paths.json` (`db/layout.rs`) zaczyna wskazywać ten profil. Nowe profile dostają nowe, puste pliki. Stare hasło resetu zostaje hasłem kasowania tego profilu, nie hasłem wejścia. Użytkownik może później ustawić hasło wejścia osobno.

Wariant odrzucony na start: jeden plik SQLite i kolumna `profile_id` przy każdym wierszu. Miesza kopie zapasowe, BrickAir i dzisiejsze zapytania, które zakładają jedną kolekcję (`db/reports.rs`, `db/sales.rs`).

### Pliki

- Zmieniane: `src-tauri/src/db/layout.rs`, `src-tauri/src/lib.rs` (otwarcie bazy po wyborze), `src/App.tsx` (ekran przed resztą UI), `src/features/setup/FirstWarehouseGate.tsx` (nowy pusty profil).
- Nowe: `src/features/profiles/`, `src-tauri/src/db/profiles.rs`, `src-tauri/src/commands/profiles.rs`.
- Hasło resetu: nie ruszać semantyki `set_reset_password` poza podpisem w UI, że to nie jest login.
- Testy: istniejąca baza bez `profiles.json` otwiera się jako jeden profil i widzi te same egzemplarze; drugi profil nie widzi pierwszej kolekcji; zły hash nie otwiera; profil bez hasła otwiera się bez pytania.
- Ryzyko: zły zapis `paths.json` zgubi ścieżkę do starej bazy. Zapis atomowy i kopia `paths.json` obok.

## 4. Moduł finansowy

Nie kasować `features/accounting/AccountingPage.tsx` ani `db/accounting.rs`.

### Co da się policzyć już teraz

Z `db/reports.rs`:

- wartość zakupu sztuk na stanie: `stock_purchase_value_grosze` (suma `purchase_price_grosze` sztuk w magazynie);
- szacunek rynkowy: `stock_market_value_grosze` (zapisana wycena albo cena BrickLink / BrickOwl — `PriceSource`);
- różnica szacunku i zakupu: `unrealized_spread_grosze` — to nie jest zysk;
- zysk zamknięty: `realized_profit_grosze` z `sale_items.result_grosze`;
- przychód sprzedaży, liczba sprzedaży, prowizja, wysyłka, pakowanie, inne koszty;
- podział na kanał (`ChannelStat`) i na magazyn (`warehouse_reports`).

Z `sale_items` / `sales`: data sprzedaży, cena, koszty sprzedaży, wynik linii. Wiele sztuk na jednej sprzedaży już jest (`013`).

Z `purchases`: data, dostawca, koszty dodatkowe przyjęcia.

Z `products.product_type`: zestaw, figurka, część, typy własne (`017`).

Z `accounting.rs`: status płatności, dokumenty, koszty poza sprzedażą, limity działalności, PIT. `profitability` liczy średnie na SKU. Księga sprzedaży jest osobnym zdjęciem (`accounting_sales`), nie żywą sumą magazynu.

Czego nie ma jako gotowej serii czasowej: dziennego salda kolekcji. Jest `price_history` zmian wyceny egzemplarza i daty dokumentów. Wykres „wartość kolekcji rok temu” trzeba złożyć z historii albo przyznać, że to stan na dziś.

### Sześć liczb, osobno

| Nazwa | Źródło | Czego nie oznacza |
|---|---|---|
| Wartość magazynu | suma zakupów sztuk `IN_STOCK` i `RESERVED` | nie jest wartością rynkową |
| Szacunek rynkowy | `market_value` albo cena BL/BO | nie jest zyskiem ani pieniędzmi na koncie |
| Przychód | suma cen sprzedaży | nie jest zyskiem |
| Koszty | zakup sprzedanych + prowizja + wysyłka + pakowanie + inne + koszty księgowe | — |
| Wynik | przychód − te koszty, dla sztuk sprzedanych | nie obejmuje niesprzedanego |
| Szacunek kolekcji | magazyn liczony ceną rynkową, w tym niesprzedane | podpis w UI: szacunek, nie zysk |

`unrealized_spread` zostaje podpisany jako różnica szacunku i zakupu. Nie wchodzi do wyniku.

### Rozwój

Nowe zapytania obok `financial_report` w `db/reports.rs` (albo `db/finance_stats.rs`, jeśli plik raportów ma nie puchnąć):

- suma zakupów w zakresie dat (`purchases.purchase_date` i `purchase_items`);
- suma sprzedaży w zakresie (`sales.sale_date`, suma `sale_items.sale_price_grosze`, nie cena z nagłówka — nagłówek raportu magazynu bywa już sumą);
- wynik w zakresie;
- filtr `product_type`, magazyn (`locations`), kanał, status sztuki;
- grupowanie: dzień / miesiąc / rok z dat, które już są.

Wykresy: dane z tych zapytań, rysowane w React na stronie księgowości jako nowa sekcja „Podsumowanie”. Biblioteki wykresów w `package.json` nie ma. Wariant A: lekki własny słupek CSS, zero zależności. Wariant B: jedna biblioteka wykresów. A jest zgodne z obecnym stosem.

iOS, później: te same definicje liczb, nie ten sam ekran PIT.

### Pliki

- Zmieniane: `db/reports.rs`, `commands/reports.rs`, `features/accounting/AccountingPage.tsx`, `src/lib/reportsApi.ts` lub `accountingApi.ts`, `i18n/messages/{pl,en,de}.ts`.
- Nowe: komponent sekcji podsumowania, testy SQL obok testów w `reports.rs`.
- Baza: na ten etap bez nowych tabel. Daty i typy już są.
- Testy: sprzedaż wielu sztuk nie dubluje przychodu; sztuka bez ceny rynkowej nie wchodzi do szacunku jako 0 zł zysku; filtr `PART` nie miesza zestawów; zakres dat nie liczy sprzedaży spoza zakresu.
- Ryzyko: podwójne liczenie, jeśli ktoś zsumuje `accounting_sales.line_total` i `sale_items` naraz. Jedno źródło na jeden kafelek, podpisane w kodzie.

## 5. Zakładka Raport

W interfejsie nazywa się „Raporty” (`nav.reports` w `pl.ts`). Ekran: `features/reports/ReportsPage.tsx`. Dane: `financial_report` i `warehouse_reports`.

Już robi:

- wybór magazynu, w tym wirtualny Wanted (`WANTED_WAREHOUSE_ID = -1`);
- źródło ceny: zapisana, BrickLink, BrickOwl;
- kafle: sztuki na stanie, szacunek, różnica do zakupu, zysk zamknięty, przychód, koszty sprzedaży, stany sprzedane;
- tabelę magazynów i tabelę kanałów.

Pokrywa się z pulpitowym `dashboard_stats` (te same sumy globalne) i częściowo z księgowością (przychód, koszty, wynik). Księgowość ma dodatkowo płatności, dokumenty, PIT i koszty nieprzypisane do sztuki. Raporty mają dodatkowo przekrój magazynu i źródło ceny rynkowej.

Rekomendacja: zostawić osobną zakładkę. Nie przenosić jej w całości do księgowości i nie usuwać.

- Raporty: stan magazynów, szacunek, porównanie lokalizacji, Wanted. To nie jest księga.
- Księgowość: wynik, okresy, typy produktów, PIT, dokumenty.
- Wspólne liczby (przychód, zysk zamknięty) liczy jedna funkcja Rust. Dwa ekrany ją wołają. Nie kopiować SQL.

Nawigacja zostaje: Stan, Magazyny, Raporty w grupie magazynu; Sprzedaż obok; Księgowość osobno. Inwentaryzacja dochodzi obok Stanu, nie zamiast Raportów.

## 6. Inwentaryzacja

Nowa funkcja. Dziś jej nie ma. Stan to lista egzemplarzy (`inventory_items`), każdy z obowiązkowym, unikalnym `instance_number` (`001_init.sql`). Nie ma wiersza „część, ilość 40” bez numeru. Produkt katalogu i pozycja listy życzeń mogą nie mieć żadnego egzemplarza. To nie jest stan półki.

Dlatego inwentaryzacja w pierwszym wydaniu liczy egzemplarze, nie luźne ilości. „Produkty bez numeru” pokazują się tylko jako informacja: są w katalogu, nie ma ich na stanie, nie wchodzą do różnic półki. Osobny model ilości dla części to inny projekt i rozjedzie przyjęcia oraz sprzedaż. Nie mieszać go z pierwszą inwentaryzacją.

### Przebieg

1. Nowa sesja: nazwa, data, zakres.
2. Zakres: cały magazyn, jedna lokalizacja (`locations`), albo typ (`product_type`) w obrębie lokalizacji. Opcjonalnie jeden SKU.
3. Lista oczekujących: sztuki `IN_STOCK` i `RESERVED` w zakresie. `SOLD` nie leży na półce i nie wchodzi.
4. Szukanie / skan (ten sam kod co `parse_scan` w `phone.rs`): oznaczenie „znaleziono”.
5. Sztuka bez skanu zostaje „nie sprawdzono”. To nie jest brak.
6. Różnica powstaje dopiero, gdy użytkownik oznaczy sztukę jako brak albo doda fizyczny nadmiar.
7. Podsumowanie: brak, nadmiar, sprawdzone, nietknięte.
8. Zatwierdzenie pyta drugi raz. Do tego momentu zero zmian w `inventory_items`.
9. Historia sesji zostaje w nowych tabelach, także po zatwierdzeniu.
10. Sesję da się zamknąć w trakcie i otworzyć później (`status = open`).

Zdjęcie i notatka przy linii są opcjonalne. Przydają się przy braku. Nie są wymagane.

### Zatwierdzenie a stan

Nie kasować egzemplarza. Nie ruszać `purchases`, `purchase_items`, `sales` ani `sale_items`.

- Brak: ruch `stock_movements` typu `ADJUSTMENT` (ten typ już jest w `001`) z notatką sesji. Status sztuki: nowa wartość, na przykład `MISSING`, albo lokalizacja systemowa „Brak”. Wariant zalecany: status `MISSING`, bo lokalizacja „Brak” miesza się z prawdziwymi magazynami. Sztuka znika ze stanu dostępnego do sprzedaży. Zakup zostaje. Cofnięcie sesji przywraca poprzedni status z ruchu.
- Nadmiar: nie tworzyć przyjęcia zakupowego po cichu. Użytkownik dostaje szkic nowej sztuki (numer z `crates/domain`, zakup 0 albo kwota wpisana ręcznie, źródło „inwentaryzacja”). Zapis dopiero po zatwierdzeniu, plus ruch `ADJUSTMENT`. Stare zakupy nietknięte.
- RESERVED uznane za brak: ten sam ruch, ale UI mówi, że sztuka była wstrzymana. Nie zdejmować rezerwacji bez tego zdania.

Przypadkowe nadpisanie: sesja `open` nie pisze do stanu. Zatwierdzenie jest jedną transakcją SQLite. Druga sesja na tę samą sztukę w zakresie nakładającym się jest blokowana, dopóki pierwsza jest otwarta.

### UI

Desktop: nowy widok w grupie magazynu, `src/features/stocktake/`. Lista po lewej, skan i „oznacz brak” po prawej. Na dole liczniki. Historia jako druga karta tego widoku.

iPhone: jeden krok na ekran (zakres → lista → skan → podsumowanie). Skaner oznacza „znaleziono”. iPad: lista i podsumowanie obok siebie.

### Pliki

- Nowe: `db/stocktake.rs`, `commands/stocktake.rs`, `services/stocktake.rs`, `src/features/stocktake/`, `src/lib/stocktakeApi.ts`.
- Zmieniane: `lib.rs` (rejestr komend), `App.tsx`, `i18n`, migracja schematu (plik SQL, nie uruchamiać jej w tym zadaniu).
- `inventory.rs`: tylko odczyt listy i, przy zatwierdzeniu, zmiana statusu + wstawienie ruchu. Nie nowa ścieżka kasowania.
- Testy: otwarta sesja nie zmienia statusu; zatwierdzony brak daje jeden `ADJUSTMENT` i nie rusza `sale_items`; cofnięcie wraca do `IN_STOCK`; dwie sesje na ten sam zakres — druga dostaje błąd; `SOLD` nie wchodzi na listę.
- Ryzyko: uznanie „nie sprawdzono” za brak. Dlatego brak jest osobnym gestem.

## 7. Aplikacja iOS

SwiftUI. Własny plik SQLite w kontenerze aplikacji. Offline. Nie odwzorowywać sidebara Reacta.

W obu aplikacjach, gdy dojdzie sync:

- profile i wybór kolekcji;
- zestawy, figurki, części (`product_type`);
- egzemplarze, lokalizacje (`code` + nazwa);
- zdjęcia egzemplarza i obraz SKU;
- skan kodu w tym samym formacie co `parse_scan`;
- lista życzeń (`products.wanted`);
- sprzedaż wielu sztuk i WZ jako podgląd;
- inwentaryzacja egzemplarzy;
- import/eksport plików już obsługiwanych na desktopie (`db/exchange.rs`, `db/import_csv.rs`);
- ustawienia waluty i języka.

Osobno:

- Desktop: BrickAir (`phone.rs`), PIT i dokumenty (`db/accounting.rs`), aktualizacje GitHub, okno Tauri. Zostają.
- iOS: Face ID, Keychain, skaner systemu, udostępnianie plików. PIT nie wchodzi do pierwszego wydania iOS. Podsumowanie finansowe (sześć liczb) może wejść później, bez księgi.

Nawigacja iOS: Kolekcja, Skan, Życzenia, Więcej. iPad: te same działy w sidebarze.

## 8. Synchronizacja

Docelowo para Desktop–iOS dla jednego profilu. Na początku tylko Wi-Fi. Przycisk „Synchronizuj teraz” i, gdy para jest zapisana, ponawianie co kilka minut oraz przy powrocie aplikacji na pierwszy plan. Brak konta, serwera i chmury. Późniejszy relay internetowy ma użyć tego samego formatu paczki. Nie budować go teraz.

BrickAir nie wozi kolekcji. Zostaje skanerem.

### Kanał

Para: urządzenie ogłasza się w LAN (mDNS). Drugie pokazuje kod. Potwierdzenie kodu na obu ekranach. Dalej kanał szyfrowany (TLS z certyfikatem przypiętym przy parowaniu albo sparowany klucz). Token w URL, tak jak dziś w `phone.rs`, nie wystarcza do bazy.

Sekrety API i hasło profilu nie wchodzą do paczki.

### Tożsamość

- Urządzenie: UUID lokalny, raz.
- Profil: UUID. Ten sam na sparowanych urządzeniach.
- Rekord: `sync_id` UUID obok dzisiejszego `INTEGER PRIMARY KEY`. Samo `id` SQLite jest lokalne. Nie wolno nim godzić dwóch baz.

### Zmiany i kasowanie

Każdy synchronizowany wiersz: `sync_id`, licznik rewizji `rev` (liczba całkowita, +1 przy każdej lokalnej zmianie), `updated_by` (UUID urządzenia), `deleted_at` gdy rekord znika z UI. `updated_at` zostaje do pokazania człowiekowi. Nie rozstrzyga konfliktu.

Zegary urządzeń się rozjeżdżają. Porównanie samych dat zgubi edycję z cofniętym zegarem. Reguła:

- ta sama `rev`, którą druga strona już ma: nic nie rób;
- `rev` ściśle większa i baza zmian tej rewizji jest potomkiem ostatniej wspólnej: przyjmij;
- dwie różne rewizje z tym samym przodkiem: konflikt, nic nie nadpisuj po cichu.

Historia do tego: krótki łańcuch `(sync_id, rev, parent_rev, device)` w tabeli zmian, nie pełny git. Przy cięciu łączności paczka jest odrzucana w całości albo przyjmowana partiami z zapisanym kursorem. Lokalna baza zostaje spójna.

### Pieniądze i magazyn

Sprzedaż, zakup, cena, status egzemplarza i ruchy: przy rozjechaniu zawsze skrzynka, nigdy cichy wybór. Reszta (notatka, opis, zdjęcie o innym skrócie) może wejść obok siebie: dwie notatki do zlepienia albo dwa zdjęcia. Zdjęcia jadą po skrócie treści, nie jako cały blob za każdym razem. Blob `inventory_photos` i pliki katalogu są poza zwykłym wierszem.

Ekran „Problemy synchronizacji”: lista par „zostało u ciebie / przyszło z drugiego urządzenia”, wybór albo „zostaw oba” tam, gdzie to ma sens (zdjęcia). Bez wyboru pieniądze stoją. Sync innych rekordów może iść dalej.

### Pliki

- Nowe na desktopie: `src-tauri/src/sync/` (para, paczka, konflikty), komendy, ekran w `src/features/sync/`.
- iOS: osobny moduł, poza tym repozytorium, ten sam format paczki opisany w jednym pliku kontraktu w repozytorium desktopu, gdy dojdzie implementacja.
- Testy: dwa pliki SQLite w teście Rust; sprzedaż edytowana po obu stronach z tą samą `rev` ląduje w skrzynce; cofnięty zegar nie wygrywa; usunięcie kontra edycja nie kasuje historii sprzedaży; zdjęcie o tym samym skrócie nie jest wysyłane drugi raz.
- Ryzyko: potraktowanie obecnego `id` jako klucza globalnego sklei dwie kolekcje. Dlatego sync nie startuje przed migracją `sync_id`.

## 9. Proponowane zmiany schematu

Nie tworzyć plików migracji w tym zadaniu. Numery poniżej są propozycją po `020`.

### 021 — profile nie w SQLite kolekcji

Katalog profili w pliku konfiguracji (obok `paths.json`), nie w `warehouse.sqlite`:

- `profile_id` TEXT UUID
- nazwa
- ścieżka pliku bazy
- ścieżka sekretów
- `has_password` (sam fakt, nie hasło)

Hash hasła wejścia, jeśli jest, w ustawieniach tej bazy, nowy klucz `profile_password`. Stary klucz `reset_password` zostaje.

### 022 — tożsamość sync

Nowe kolumny, nullable na czas uzupełnienia, potem wypełnione dla starych wierszy:

Tabele: `products`, `custom_product_types`, `locations`, `inventory_items`, `inventory_photos` (metadane; blob zostaje), `purchases`, `purchase_items`, `sales`, `sale_items`, `customers`, `stock_movements`, `price_history`.

Kolumny: `sync_id TEXT`, `rev INTEGER NOT NULL DEFAULT 1`, `parent_rev INTEGER`, `updated_by TEXT`, `deleted_at TEXT`.

Indeks unikalny na `sync_id` w każdej z tych tabel.

Nowe tabele:

- `sync_devices (device_id TEXT PRIMARY KEY, name TEXT, paired_at TEXT)`
- `sync_log (id INTEGER PRIMARY KEY, sync_id TEXT, rev INTEGER, parent_rev INTEGER, device_id TEXT, at TEXT)` — indeks `(sync_id, rev)`

`accounting_*`, `doc_counters`, `issue_counters`, `reverse_counters` nie jadą w pierwszej paczce. Zostają lokalne na desktopie. Liczniki dokumentów po sync dwóch urządzeń, które oba wystawiają WZ, to osobny problem: na start WZ wystawia tylko desktop albo licznik dostaje prefiks urządzenia. Wariant zalecany na pierwszy sync: dokument WZ tworzy jedno urządzenie (desktop), telefon tylko czyta. Inaczej numery `WZ n/rok` się zderzą.

### 023 — inwentaryzacja

- `stocktakes (id, sync_id, name, status, scope_json, started_at, closed_at, approved_at)`
- `stocktake_lines (id, stocktake_id, inventory_item_id NULL, sync_id, expected_state, found_state, note, photo_id NULL)`

`status`: `open`, `approved`, `cancelled`. `found_state`: `unchecked`, `found`, `missing`, `surplus`. `inventory_item_id` NULL tylko dla nadmiaru jeszcze bez szkicu.

Status `MISSING` na `inventory_items` wymaga zmiany CHECK. Dziś CHECK to `IN_STOCK`, `RESERVED`, `SOLD` (`001`). Nowa migracja musi przebudować tabelę tak, jak `009` i `017` przebudowywały `products`, bo SQLite nie zmienia CHECK przez `ALTER`.

### Finanse

Bez nowych tabel na statystyki. Okres i typ bierze się z kolumn, które już są.

## 10. Plan migracji istniejących danych

1. Kopia pliku bazy i `secrets/` przed jakąkolwiek migracją (`db/backup.rs` już robi kopię przy starcie; przy migracji schematu i tak kopia ręczna w kodzie migracji, tak jak przy przebudowie tabel).
2. Profil „Domyślny” wskazuje dotychczasowy `warehouse.sqlite`. Żadnego `INSERT` kolekcji.
3. `sync_id`: `lower(hex(randomblob(16)))` w formacie UUID dla każdego istniejącego wiersza. `rev = 1`, `parent_rev` NULL, `deleted_at` NULL. Jednorazowo, w transakcji.
4. Nowe zapisy nadają `sync_id` w aplikacji, nie tylko w SQL.
5. Stare kopie sprzed migracji da się otworzyć tylko wersją sprzed migracji. Po migracji aplikacja nie schodzi w dół schematu. To trzeba napisać w changelogu.
6. BrickAir i sprzedaż wielu sztuk działają na tych samych wierszach. Test: po uzupełnieniu `sync_id` istniejąca sprzedaż i WZ czytają się tak samo.

Gdy uzupełnienie `sync_id` się nie uda, transakcja się zwija. Baza zostaje na schemacie sprzed tej migracji tylko jeśli migrator tak działa dziś (`schema_migrations` zapisuje wersję po sukcesie — sprawdzić przy implementacji w `migrate.rs` i nie oznaczać wersji przed commitem).

## 11. Ryzyka i ograniczenie

| Ryzyko | Ograniczenie |
|---|---|
| Stara baza nie otwiera się po profilach | Domyślny profil = dotychczasowa ścieżka, test na kopii prawdziwego pliku |
| Sync po `id` SQLite | Zakaz paczki bez `sync_id` |
| Cichy wybór nowszej daty | `rev` + skrzynka dla pieniędzy i statusów |
| Inwentaryzacja kasuje sprzedaż | Brak `DELETE` na `inventory_items` w module; test regresji |
| „Nie sprawdzono” staje się brakiem | Osobny stan linii |
| Podwójny przychód raport vs księga | Jedna funkcja na kafel |
| BrickAir jako sync | Nie podłączać `dispatch` do paczki profilu |
| Hasło resetu mylone z logowaniem | Osobny klucz i osobny tekst w UI |
| Numery WZ z dwóch urządzeń | W pierwszym sync dokumenty wystawia jeden węzeł |
| Face ID bez hasła | Tryb 2 wymaga hasła albo wraca do listy |
| Sekrety API w paczce | Lista wykluczeń w kodzie paczki, test że `account.*` nie wychodzi |

## 12. Etapy

| Etap | Treść | Rząd wielkości |
|---|---|---|
| 0 | Spójne oznaczenie wersji, gdy pierwszy kawałek 0.1.6 naprawdę wchodzi | 1 dzień |
| 1 | Profile na desktopie, stara baza jako Domyślny, hasło wejścia opcjonalne | 1–2 tygodnie |
| 2 | Statystyki finansowe na danych, które już są, bez nowych tabel | 1–2 tygodnie |
| 3 | Inwentaryzacja egzemplarzy, status `MISSING`, ruchy `ADJUSTMENT` | 2–3 tygodnie |
| 4 | Migracja `sync_id` / `rev` / groby, nadal bez sieci | 1–2 tygodnie |
| 5 | iOS: kolekcja, skaner, lokalna baza, profile bez sync | 3–5 tygodni |
| 6 | Para Wi-Fi, sync ręczny, skrzynka konfliktów, zdjęcia po skrócie | 3–5 tygodni |
| 7 | Sync automatyczny, import na iOS, Face ID | 2–3 tygodnie |

To rząd wielkości dla jednej osoby, nie termin.

## 13. Zależności

- Etap 5 nie wysyła danych przed etapem 4.
- Etap 6 wymaga 1 (profil UUID) i 4 (`sync_id`).
- Face ID (koniec etapu 7) wymaga hasła profilu z etapu 1.
- Etap 2 nie czeka na iOS ani na sync.
- Etap 3 nie czeka na sync. `sync_id` dla nowych tabel inwentaryzacji dokłada się w etapie 4, jeśli tabele powstaną wcześniej — kolumny mogą wejść od razu puste znaczeniowo (`rev = 1`), by nie przebudowywać ich drugi raz.
- BrickAir nie blokuje żadnego etapu i żaden etap go nie usuwa.
- Księgowość PIT nie blokuje iOS.

## 14. Kolejność implementacji

1. Profile desktop (etap 1). Bez tego iOS i sync nie mają czego sparować, a obecna baza musi dostać właściciela bez przepisywania wierszy.
2. Finanse na istniejących zapytaniach (etap 2). Nie zależy od sieci. Użytkownik widzi efekt zanim powstanie telefon.
3. Inwentaryzacja (etap 3). Też lokalna. Dotyka stanu, więc przed sync, żeby ruchy `MISSING` miały już `sync_id` od pierwszej migracji sieciowej, a nie łatkę po fakcie.
4. Migracja tożsamości (etap 4).
5. Dopiero iOS i para.

W obrębie etapu 1 najpierw ścieżka „otwórz starą bazę jako Domyślny”, potem ekran wyboru, potem hasło. Nie zaczynać od Face ID ani od mDNS.

## 15. Czego nie robić w pierwszym etapie

- Aplikacji iOS i FFI.
- Synchronizacji, mDNS, TLS pary, skrzynki konfliktów.
- Relayu internetowego, konta, chmury.
- Kasowania BrickAir i przerabiania `phone.rs` na protokół sync.
- Przenoszenia PIT na telefon.
- Modelu „część bez egzemplarza, sama ilość”.
- Nowej biblioteki wykresów, jeśli wystarczy prosty słupek.
- Zmieniania hasła resetu w hasło logowania.
- Scalania zakładek Raporty i Księgowość.
- Usuwania egzemplarzy z poziomu inwentaryzacji.
- Bumpu wersji, dopóki etap 1 nie jest zrobiony i opisany w changelogu.

## Wersje

Sprawdzone pliki, wszystkie `0.1.4`:

- `package.json` — `"version": "0.1.4"`
- `src-tauri/Cargo.toml` — `version = "0.1.4"`
- `src-tauri/tauri.conf.json` — `"version": "0.1.4"`
- `src/lib/appMeta.ts` — `APP_VERSION = "0.1.4"`, data `2026-12-17`

To samo mają `package-lock.json` (pola `version` przy korzeniu) i `Cargo.lock` przy pakiecie `lego-warehouse`. Najnowszy nagłówek `public/app-changelog.pl.txt` to `v0.1.4 — 2026-12-17`.

Ciągu `0.1.5` w tych miejscach nie ma. Rozbieżność z rozmową bierze się stąd, że 0.1.5 padło jako nazwa „obecnej aplikacji”, a repozytorium tej nazwy nie dostało. Drzewo może mieć zmiany nieujęte w opisie 0.1.4. To nadal nie jest wydanie 0.1.5, dopóki te pliki i changelog nie zostaną razem podniesione.

Żeby 0.1.6 było jednym wydaniem, jednego dnia podnieść razem: cztery pliki z listy, odpowiednie pola `package-lock.json`, wpis `lego-warehouse` w `Cargo.lock`, nagłówki changelogów (`changelog.txt`, `changelog.{pl,en,de}.txt`, `public/app-changelog.{pl,en,de}.txt`) i `APP_RELEASE_DATE`. Nie robić tego przed pierwszym mergowanym etapem. Nie zostawiać UI na 0.1.6 przy `tauri.conf.json` na 0.1.4 — updater i ekran O programie rozjadą się z plikiem instalacji.

## Od czego zacząć

Od etapu 1: ekran profilu, który istniejący `warehouse.sqlite` otwiera jako „Domyślny”, bez ruszania wierszy kolekcji i bez ruszania hasła resetu. To najmniejszy krok, który nie kłamie, że synchronizacja i iOS już są, a bez niego kolejne etapy nie mają właściciela danych.
