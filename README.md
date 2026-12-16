# Retro

Tablica do retrospektyw zespołowych w czasie rzeczywistym, w stylu połączenia retro boardu z FigJamem. Każdy pokój ma własny link, a uczestnicy nie zakładają kont: przy wejściu podają tylko imię.

- Karteczki w 6 kolorach, przyklejane i przesuwane w dowolnym miejscu tablicy.
- Obrazki: wklejanie Cmd + V, przeciąganie plików na tablicę albo przycisk „+ Obrazek”. Obrazki są pomniejszane do 1200 px. Wklejony tekst od razu staje się karteczką.
- Etapy: pisanie (cudze karteczki zakryte), odkrycie (widać autorów), głosowanie, dyskusja z rankingiem.
- Kursory innych osób i przesuwanie karteczek widoczne na żywo.
- Cofanie i przywracanie własnych zmian: Cmd + Z i Cmd + Shift + Z (na Windowsie Ctrl + Z i Ctrl + Y) albo strzałki na pasku narzędzi.
- Sekcje z szablonu jako tło (prowadzący przesuwa je, zmienia rozmiar i nazwy), timer, lista akcji, kopiowanie podsumowania.

## Wdrożenie na Render.com

Szczegółowa instrukcja krok po kroku jest w pliku `WDROZENIE.md`. W skrócie: wrzuć pliki do repozytorium na GitHubie, a potem w Render utwórz **Web Service** z tego repozytorium (Build Command `npm install`, Start Command `npm start`, plan Free).

## Uruchomienie lokalne

```bash
npm install
npm start
```

Aplikacja działa pod adresem http://localhost:3000. Zmienna `PORT` zmienia port, a `DATA_FILE` plik z danymi (domyślnie `data/rooms.json`).

## Testy

```bash
npm test
```

## Architektura

- `server.js`: Express + WebSocket (`ws`). Stan pokoi jest w pamięci i zapisywany do pliku JSON. Serwer wysyła każdemu uczestnikowi jego własny widok, więc treść i autorzy zakrytych karteczek nie trafiają do przeglądarki przed odkryciem. Pozycje kursorów są tylko przekazywane dalej, nie zapisywane.
- `public/`: frontend w czystym JS, bez kroku budowania.

Ograniczenia: aplikacja działa jako jedna instancja. Uprawnienia prowadzącego są przypisane do przeglądarki, w której utworzono pokój. Pokoje nieużywane przez 90 dni są usuwane.
