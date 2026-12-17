# Jak opublikować Retro na Render.com

Zajmie to ok. 10 minut. Potrzebujesz tylko przeglądarki. Oba konta są darmowe.

## Krok 1. Wrzuć aplikację na GitHuba

1. Rozpakuj plik `retro-app.zip`. Powstanie folder `retro-app`.
2. Wejdź na https://github.com i załóż konto albo się zaloguj.
3. Kliknij **+** w prawym górnym rogu, potem **New repository**.
4. Wpisz nazwę, np. `retro`. Możesz zaznaczyć **Private**. Kliknij **Create repository**.
5. Na stronie nowego repozytorium kliknij link **uploading an existing file**.
6. Otwórz folder `retro-app`, zaznacz **całą jego zawartość** (pliki i foldery `public`, `test`, a nie sam folder `retro-app`) i przeciągnij ją do okna przeglądarki.
7. Poczekaj, aż pliki się wgrają, i kliknij zielony przycisk **Commit changes**.

Sprawdź, że na liście plików w repozytorium widać `package.json` i `server.js` bezpośrednio, a nie wewnątrz folderu.

## Krok 2. Uruchom aplikację na Render

1. Wejdź na https://render.com i kliknij **Get Started**. Najprościej zalogować się przez **GitHub**.
2. Kliknij **+ New** (u góry), potem **Web Service**.
3. Wybierz **Git Provider → GitHub**. Jeśli Render poprosi o dostęp do repozytoriów, zezwól na dostęp do repozytorium `retro`.
4. Wybierz repozytorium `retro` z listy i uzupełnij:
   - **Name:** np. `retro-tsh` (od tego zależy adres strony),
   - **Language:** `Node`,
   - **Build Command:** `npm install`,
   - **Start Command:** `npm start`,
   - **Instance Type:** **Free**.
5. Kliknij **Deploy Web Service**.
6. Poczekaj 2–4 minuty, aż w logach pojawi się `Retro działa na...`, a status zmieni się na **Live**.

U góry strony serwisu zobaczysz adres w stylu `https://retro-tsh.onrender.com`. To link do Twojej aplikacji.

## Krok 3. Zapis pokoi w Supabase

Bez tego kroku aplikacja działa, ale pokoje znikają, gdy Render uśpi serwer (po ok. 15 minutach bez ruchu). Z Supabase pokoje, karteczki i obrazki zostają na stałe.

### 3a. Załóż projekt

1. Wejdź na https://supabase.com i kliknij **Start your project**. Najprościej zalogować się przez **GitHub**.
2. Kliknij **New project**. Wpisz nazwę, np. `retro`, wymyśl hasło do bazy (nie będzie potrzebne w aplikacji) i wybierz region **Central EU (Frankfurt)**. Plan **Free**.
3. Kliknij **Create new project** i poczekaj ok. 2 minuty.

### 3b. Utwórz tabelę i miejsce na obrazki

1. W menu po lewej wybierz **SQL Editor**, potem **New query**.
2. Otwórz plik `supabase.sql` z folderu `retro-app` (np. w Notatniku lub TextEdit), skopiuj całą zawartość i wklej ją w edytor.
3. Kliknij **Run**. Powinien pojawić się komunikat `Success. No rows returned`.

### 3c. Skopiuj adres i klucz

1. Kliknij **Project Settings** (ikona zębatki na dole menu).
2. W zakładce **Data API** (albo **API**) skopiuj **Project URL**, np. `https://abcdefgh.supabase.co`.
3. W zakładce **API Keys** skopiuj klucz **secret** (zaczyna się od `sb_secret_`). Jeśli go nie widać, kliknij **Create new API keys**. W starszych projektach jest to klucz **service_role** na karcie **Legacy API keys**.

Klucz secret daje pełny dostęp do bazy. Wklejaj go tylko w Render i nikomu go nie wysyłaj, także na czacie.

### 3d. Podaj je w Render

1. W Render otwórz swój serwis i w menu po lewej wybierz **Environment**.
2. Kliknij **Add Environment Variable** i dodaj dwie zmienne:
   - `SUPABASE_URL`: adres projektu z kroku 3c,
   - `SUPABASE_SERVICE_KEY`: klucz secret z kroku 3c.
3. Kliknij **Save, rebuild, and deploy**.
4. W zakładce **Logs** po chwili powinno pojawić się `Wczytano 0 pokoi (Supabase)` i `Retro działa na...`.

Sprawdzenie: utwórz pokój i dodaj karteczkę. W Supabase w **Table Editor** w tabeli `retro_rooms` po kilku sekundach pojawi się wiersz.

## Krok 4. Prowadzenie retro

1. Otwórz adres aplikacji, wpisz nazwę retrospektywy i kliknij **Utwórz pokój**. Zostajesz prowadzącym.
2. Kliknij **Kopiuj link do pokoju** i wyślij link zespołowi, np. na Slacku.
3. Każdy otwiera link i podaje imię. Konto nie jest potrzebne.
4. Na koniec kliknij **Kopiuj podsumowanie** i wklej je np. do Confluence.

## Co warto wiedzieć o darmowych planach

- **Usypianie Render:** po ok. 15 minutach bez ruchu serwer się usypia. Pierwsze wejście potem trwa do minuty. Otwórz link kilka minut przed spotkaniem. Pokoje w Supabase zostają.
- **Pauza Supabase:** darmowy projekt Supabase, który przez 7 dni nie był używany, zostaje wstrzymany. Dane nie znikają. Gdy to się stanie, aplikacja nie wystartuje, a w logach Render zobaczysz `Nie udało się wczytać pokoi`. Wtedy w Supabase otwórz projekt, kliknij **Restore project**, poczekaj kilka minut i w Render kliknij **Manual Deploy → Restart service**. Supabase wysyła e-mail przed wstrzymaniem.
- Bez Supabase (krok 3 pominięty) pokoje znikają przy każdym uśpieniu serwera. Wtedy **zawsze skopiuj podsumowanie na koniec spotkania**.
- Pokoje nieużywane przez 90 dni są usuwane automatycznie.

## Aktualizacja aplikacji

Gdy dostaniesz nową wersję plików, wgraj je do repozytorium tak jak w kroku 1 (**Add file → Upload files**). Render sam wdroży nową wersję w ciągu kilku minut.

### Wgrywanie nowej wersji krok po kroku

1. Rozpakuj nową paczkę `retro-app.zip`.
2. Otwórz swoje repozytorium na GitHubie i kliknij **Add file → Upload files**.
3. Przeciągnij całą zawartość nowego folderu `retro-app`, tak jak za pierwszym razem. GitHub nadpisze zmienione pliki.
4. Kliknij **Commit changes**.
5. W Render w zakładce **Events** zobaczysz nowe wdrożenie. Po 2–4 minutach status wróci do **Live**.
