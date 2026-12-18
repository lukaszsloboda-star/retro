# Retro

Tablica do retrospektyw zespołowych w czasie rzeczywistym, w stylu połączenia retro boardu z FigJamem. Każdy pokój ma własny link, a uczestnicy nie zakładają kont: przy wejściu podają tylko imię.

- Karteczki w 6 kolorach, przyklejane i przesuwane w dowolnym miejscu tablicy.
- Obrazki: wklejanie Cmd + V, przeciąganie plików na tablicę albo przycisk „+ Obrazek”. Obrazki są pomniejszane do 1200 px. Wklejony tekst od razu staje się karteczką.
- Etapy: pisanie (cudze karteczki zakryte), odkrycie (widać autorów), głosowanie, dyskusja z rankingiem.
- Kursory innych osób i przesuwanie karteczek widoczne na żywo.
- Cofanie i przywracanie własnych zmian: Cmd + Z i Cmd + Shift + Z (na Windowsie Ctrl + Z i Ctrl + Y) albo strzałki na pasku narzędzi.
- Sekcje z szablonu jako tło (prowadzący przesuwa je, zmienia rozmiar, nazwy i kolory), timer, lista akcji, kopiowanie podsumowania.
- Gotowość do odkrycia: w etapie pisania każdy klika „Jestem gotowy/a”, a panel pokazuje, kto jeszcze pisze.
- Emotki: naklejki na tablicy („😊 Emotka”) i reakcje pod karteczkami.
- Muzyka w tle dla całego pokoju (Lo-fi, Spokojna, Energiczna), generowana w przeglądarce. Włącza ją prowadzący, głośność każdy ustawia u siebie.
- Przekazanie prowadzenia innej osobie w pokoju.
- Tryb jasny i ciemny.
- Tablica rośnie sama, gdy karteczki trafiają blisko jej krawędzi; przycisk ⊞ przy powiększeniu dodaje miejsce od razu.

## Wdrożenie na Render.com

Szczegółowa instrukcja krok po kroku jest w pliku `WDROZENIE.md`. W skrócie: wrzuć pliki do repozytorium na GitHubie, a potem w Render utwórz **Web Service** z tego repozytorium (Build Command `npm install`, Start Command `npm start`, plan Free).

Żeby pokoje przetrwały uśpienie i restart serwera, załóż darmowy projekt Supabase, uruchom w nim `supabase.sql` i ustaw w Render zmienne `SUPABASE_URL` oraz `SUPABASE_SERVICE_KEY` (klucz secret lub service_role).

## Uruchomienie lokalne

```bash
npm install
npm start
```

Aplikacja działa pod adresem http://localhost:3000. Zmienna `PORT` zmienia port, a `DATA_FILE` plik z danymi (domyślnie `data/rooms.json`). Bez zmiennych Supabase dane są zapisywane lokalnie w plikach.

## Testy

```bash
npm test
```

## Architektura

- `server.js`: Express + WebSocket (`ws`). Stan pokoi jest w pamięci, a zmiany są zapisywane co ok. 1,5 s (i przy zatrzymaniu serwera) przez `store.js`: do tabeli `retro_rooms` i prywatnego bucketu `retro-images` w Supabase albo, bez konfiguracji Supabase, do plików. Klucz Supabase zna tylko serwer. Serwer wysyła każdemu uczestnikowi jego własny widok, więc treść i autorzy zakrytych karteczek nie trafiają do przeglądarki przed odkryciem. Pozycje kursorów są tylko przekazywane dalej, nie zapisywane.
- `public/`: frontend w czystym JS, bez kroku budowania.

Ograniczenia: aplikacja działa jako jedna instancja. Uprawnienia prowadzącego są przypisane do przeglądarki, w której utworzono pokój. Pokoje nieużywane przez 90 dni są usuwane.
