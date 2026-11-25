# TRY-254 — import wyciągów PDF i CSV w Household

## Stan obecny

- ImportStatementForm.tsx dopuszcza tylko CSV i wysyła multipart do niezarejestrowanej trasy POST /households/:householdId/imports. Brakuje wyboru rachunku, mapowania kolumn, podglądu i zatwierdzenia.
- transactions.routes.ts udostępnia JSON preview z accountId, csvContent i columnMapping oraz confirm z accountId i pełnymi wierszami. Obie trasy wymagają członkostwa. Domena stosuje visibleAccountIds, więc obejmuje też reguły prywatnych rachunków. W web i E2E nie znaleziono ich wywołań. Przed zmianą kontraktu sprawdzić pozostałych konsumentów.
- statement-import.service.ts czyta CSV z przecinkiem i ignoruje pierwszy wiersz. Brak kwoty może stać się zerem. Walidacja dat sprawdza kształt, a błąd wiersza może przerwać cały podgląd. Porównanie duplikatów czyta historię całego rachunku. Confirm ufa wartościom klienta, tworzy nowe ID partii przy każdym żądaniu i zapisuje wiersze pojedynczo. Błąd w połowie grozi częściowym zapisem.
- Waluta należy do Household. Konto i transakcja nie przechowują własnej waluty. Kwota to Decimal(15,2), data to typ bazodanowy Date. Indeks rachunek–data pozwala zawęzić szukanie duplikatów.
- Fastify rejestruje multipart z globalnym limitem 20 MiB. Obraz API instaluje poppler-utils. Obecny moduł OCR używa pdftocairo i ogranicza renderowanie do pięciu stron. Lokalne polecenia pdfinfo i pdftotext nie były dostępne w PATH podczas analizy.

## Wybór ekstraktora

| Opcja | Ocena |
| --- | --- |
| Poppler w API | Rekomendacja. Wykorzystuje pakiet już obecny w obrazie. Sprawdzić pdfinfo, pdftotext -layout i wyjście pozycjonowane na próbce w docelowym obrazie. |
| PDF.js w API | Alternatywa, jeśli Poppler gubi strukturę tabeli. Udostępnia pozycje tekstu. Wymaga nowej zależności i potwierdzenia zgodności z Node 24 oraz Alpine. |
| OCR | Osobna decyzja po ocenie jakości, kosztu i prywatności. Obecna ścieżka renderowania ograniczona do pięciu stron nie gwarantuje kompletności wyciągu. |

[Dokumentacja pdftotext](https://github.com/tsdgeos/poppler_mirror/blob/master/utils/pdftotext.1) · [PDF.js](https://github.com/mozilla/pdf.js)

~~~mermaid
flowchart LR
    File["Rachunek i plik"] --> Preview["API podglądu"]
    Preview --> CSV["Mapowanie CSV"]
    Preview --> PDF["Ekstrakcja PDF"]
    CSV --> Validate["Wspólna walidacja"]
    PDF --> Validate
    Validate --> Review["Podgląd i wybór pozycji"]
    Review --> Confirm["Potwierdzenie"]
    Confirm --> Ledger["Atomowy zapis i odświeżenie listy"]
~~~

## Implementacja

1. **Próbki i granice PDF.** Odtworzyć układ wyciągu użytkownika na zanonimizowanej lub syntetycznej próbce. Uwzględnić kilka stron, wielowierszowe opisy, powtarzane nagłówki, uznania, obciążenia, salda i ewentualną walutę. Obsługiwane układy identyfikować po strukturze i nagłówkach. Potwierdzić narzędzia w obrazie i CI, sprawdzić wersję i skan obrazu. Ustalić limity bajtów, stron, wierszy, czasu, wyjścia i równoległych ekstrakcji na podstawie pomiaru. Zwracać błąd limitu zamiast ucinać plik. Przetwarzać PDF lokalnie w ograniczonym subprocessie bez powłoki i usuwać plik tymczasowy także po błędzie. Skan, plik zaszyfrowany, uszkodzony i obcy układ mają czytelne komunikaty.
2. **Kontrakt i bezpieczeństwo podglądu.** Użyć multipart z jednym plikiem, accountId oraz mapowaniem dla CSV. Zachować istniejący kontrakt JSON na osobnej trasie lub przez obsługę typów treści, jeżeli audyt ujawni aktywnych klientów. Przed ekstrakcją sprawdzić członkostwo, widoczność rachunku i przynależność do Household. Odpowiedź zawiera ID podglądu, walutę Household oraz pozycje z ID, lokalizacją w pliku, datą, kwotą, kontrahentem, opisem i błędami lub ostrzeżeniami. Plik i jego metadane nie trafiają do logów.
3. **Normalizacja.** CSV obsługuje UTF-8 z BOM, cudzysłowy, przecinek oraz średnik z możliwością korekty separatora. Użyć tego samego parsera do odczytu nagłówków i importu, walidować całkowite indeksy kolumn. PDF odróżnia saldo od kwoty, ustala znak kierunku, składa opisy i zachowuje wszystkie strony. Przy dostępnych saldach dla pełnego okresu sprawdzić sumę operacji i odrzucić rozbieżność. Wspólna walidacja sprawdza datę kalendarzową, obecność, znak, zakres i precyzję kwoty bez używania float. CSV bez waluty przyjmuje walutę Household pokazaną w podglądzie. Rozpoznaną niezgodną walutę odrzucić bez przewalutowania. Błąd pojedynczej pozycji oznaczyć w podglądzie. Niepewna struktura lub kompletność blokuje cały dokument. Dopasowania daty, kwoty i kontrahenta są ostrzeżeniami, ponieważ identyczne płatności bywają poprawne. Zapytanie zawęzić do rachunku i zakresu dat.
4. **Atomowe potwierdzenie.** Dodać sesję importu w bazie Household z właścicielem, rachunkiem, zweryfikowanymi wierszami i terminem wygaśnięcia. Klient potwierdza ID sesji i wybrane ID pozycji. Serwer ponownie sprawdza uprawnienia i odrzuca pusty wybór, nieistniejące, powtórzone i błędne pozycje. W jednej transakcji zająć sesję, ponownie sprawdzić nowe ostrzeżenia o duplikatach i zapisać całość pod jednym importBatchId z categorizationSource IMPORT. Zbiorczo pobrać reguły kategorii, zachowując ich priorytet. Zserializować potwierdzanie dwóch sesji na tym samym rachunku. Gdy pojawiło się nowe ostrzeżenie, zwrócić konflikt do ponownego przeglądu. Ten sam wybór w tej samej zakończonej sesji zwraca zapisany wynik, a inny wybór zwraca konflikt. Ponowne przesłanie pliku tworzy nową sesję z podglądem potencjalnych duplikatów. Po zatwierdzeniu usunąć treść podglądu i zostawić minimalny wynik oraz identyfikator wyboru do obsługi ponowień. Porzucone sesje czyścić po wygaśnięciu.
5. **Interfejs.** Wybrać rachunek i plik PDF/CSV. Dla CSV pokazać mapowanie. W podglądzie wyświetlić kwotę, walutę, datę, opis i status. Błędne pozycje są nieaktywne, a podejrzane duplikaty domyślnie odznaczone i wymagają świadomego wyboru. Zmiana rachunku lub pliku resetuje podgląd. Obsłużyć brak rachunków, wygaśnięcie sesji, ponowienie po błędzie sieci i komunikaty PL/EN. Po zatwierdzeniu pokazać liczbę transakcji i odświeżyć listę dla wybranego rachunku.
6. **Dokumentacja i wydanie.** Uaktualnić README i docs/household-mode.md o formaty, kontrakt, limity, retencję i ponowienia. Sprawdzić workflow migracji Household i użyć właściwej ścieżki. Wdrożyć migrację addytywną, API i UI w tej kolejności. Wycofywać UI przed API, zachowując schemat i istniejące wpisy. Obserwować czasy przetwarzania, kody błędów i liczbę zatwierdzonych pozycji bez treści wyciągu lub nazw plików.

## Weryfikacja

| Poziom | Przypadki |
| --- | --- |
| Domena | Wielostronicowy PDF ze sprawdzonym znakiem i sumą, niezgodne salda, CSV z BOM i średnikiem, wadliwa data, brak kwoty, niezgodna waluta, legalne identyczne płatności. |
| API i baza | Inne Household, cudzy prywatny rachunek, cofnięcie uprawnień po podglądzie, limity, skan, szyfrowanie i uszkodzony plik. Wymuszony rollback, dwa jednoczesne potwierdzenia, utracona odpowiedź HTTP i ponowienie. |
| Playwright | Osobne pełne przebiegi PDF i CSV na rzeczywistym API. Sprawdzić konkretne daty, kwoty, znaki, rachunek i zapis po potwierdzeniu. Brak zapisu po podglądzie, anulowaniu i błędzie. Użyć fixture z household-ledger.spec.ts. |
| Obraz API | Smoke test pdfinfo i pdftotext na próbce wielostronicowej, skan końcowego obrazu, uruchomienie testów w CI. |

~~~sh
pnpm --filter @ksiegowy/household-service test -- src/domain/statement-import.service.test.ts
pnpm --filter @ksiegowy/api exec vitest run src/routes/household/statement-file.test.ts
STATEMENT_IMPORT_E2E=true pnpm --filter @ksiegowy/e2e test -- tests/household-statement-import.spec.ts
~~~

Sprawdzić też typecheck i build dotkniętych pakietów. Warunek wydania PDF to zgodność danych z ręcznie sprawdzoną próbką docelowego układu. Na etapie planowania plik użytkownika pozostaje niezweryfikowany. Pierwsze wydanie obsługuje PDF z warstwą tekstową. Dla skanów interfejs wskazuje opcję CSV.

## Stan po implementacji

- Podgląd multipart, mapowanie CSV, ekstrakcja Poppler i atomowe potwierdzenie są podłączone do formularza Household. Kwoty i waluta są sprawdzane przed zapisem. Sesja przechowuje wynik potwierdzenia przez 24 godziny.
- Obsługiwany układ PDF jest opisany w [dokumentacji Household](../../household-mode.md#statement-import-pdf-and-csv). Parser dołącza zawinięcia mieszczące się w kolumnie opisu. Dodano osobny odczyt układu BNP Paribas z podsumowaniem pod transakcjami lub na osobnej stronie oraz z informacjami bankowymi po podsumowaniu. Próbkę użytkownika sprawdzono lokalnie pod kątem kompletności pozycji i zgodności sald.
- Testy ekstrakcji znajdują się w statement-file.test.ts. Testy przeglądarkowe używają rzeczywistego API i PostgreSQL. Sprawdzają import CSV, ponowienie zatwierdzenia, dwustronicowy PDF, brak zapisu przed zatwierdzeniem, odrzucenie uszkodzonego PDF i inną walutę. CI uruchamia je w zadaniu integracyjnym.
- Lokalnie zastosowano migracje na tymczasowym PostgreSQL. Sprawdzono typy API, web i E2E oraz build Household. Testy przeglądarkowe użyły narzędzi Poppler z istniejącego obrazu API.
