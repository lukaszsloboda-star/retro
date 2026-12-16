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

## Krok 3. Prowadzenie retro

1. Otwórz adres aplikacji, wpisz nazwę retrospektywy i kliknij **Utwórz pokój**. Zostajesz prowadzącym.
2. Kliknij **Kopiuj link do pokoju** i wyślij link zespołowi, np. na Slacku.
3. Każdy otwiera link i podaje imię. Konto nie jest potrzebne.
4. Na koniec kliknij **Kopiuj podsumowanie** i wklej je np. do Confluence.

## Co warto wiedzieć o darmowym planie

- **Usypianie:** po ok. 15 minutach bez ruchu serwer się usypia. Pierwsze wejście potem trwa do minuty. Otwórz link kilka minut przed spotkaniem.
- **Dane są tymczasowe:** gdy serwer się uśpi albo zrestartuje, pokoje, karteczki i obrazki znikają. W trakcie retro to nie przeszkadza, ale **zawsze skopiuj podsumowanie na koniec spotkania**.
- Jeśli chcesz, żeby pokoje zostawały na stałe, potrzebny jest płatny plan Render z dyskiem (od ok. 7 USD miesięcznie plus koszt dysku).

## Aktualizacja aplikacji

Gdy dostaniesz nową wersję plików, wgraj je do repozytorium tak jak w kroku 1 (**Add file → Upload files**). Render sam wdroży nową wersję w ciągu kilku minut.

### Wgrywanie nowej wersji krok po kroku

1. Rozpakuj nową paczkę `retro-app.zip`.
2. Otwórz swoje repozytorium na GitHubie i kliknij **Add file → Upload files**.
3. Przeciągnij całą zawartość nowego folderu `retro-app`, tak jak za pierwszym razem. GitHub nadpisze zmienione pliki.
4. Kliknij **Commit changes**.
5. W Render w zakładce **Events** zobaczysz nowe wdrożenie. Po 2–4 minutach status wróci do **Live**.
