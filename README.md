# IoT Web Dashboard – Inteligentný skleník

**Autor:** Lukáš Maximovič
**Predmet:** Laboratórny tréning – Digitálne technológie

## Téma a účel zariadenia

Webové rozhranie pre **inteligentný skleník** riadený doskou ESP8266. Zariadenie meria teplotu a vlhkosť vzduchu, vlhkosť pôdy a osvetlenie a umožňuje ovládať vetranie, zavlažovanie a prisvetľovanie. Hodnoty senzorov sú zatiaľ **simulované softvérovo**, fyzická doska nie je potrebná.

| Svetlý režim | Tmavý režim |
| --- | --- |
| ![Svetlý režim](docs/screenshot.png) | ![Tmavý režim](docs/screenshot-dark.png) |

## Implementované funkcie

- 5 simulovaných veličín: teplota, vlhkosť vzduchu, vlhkosť pôdy, osvetlenie, hladina vody v zásobníku (aktualizácia každé 2 s bez načítania stránky)
- 5 nezávislých vypínačov: vetranie, zavlažovanie, prisvetľovanie, kúrenie, tienenie
- Posuvník aj textové pole pre cieľovú teplotu (**15–30 °C**, nad 30 °C majú rastliny problém) s ošetrením neplatného vstupu
- **4 automatiky**, každá sa zapína samostatne a prahy sa dajú nastaviť:
  - vetranie podľa cieľovej teploty (s hysteréziou)
  - zavlažovanie, keď vlhkosť pôdy klesne pod nastavené % (10–60 %)
  - ochrana pred mrazom: ohrievač sa zapne pod nastavenou teplotou (2–15 °C, napr. 10 °C alebo 5 °C pri odolných plodinách)
  - tienenie: tieniaca sieť sa zatiahne nad nastavenou teplotou (25–40 °C, predvolene 30 °C)
- Zásobník vody: zavlažovanie ho spotrebúva, pri poklese pod 20 % a pri prázdnom zásobníku sa zobrazí **upozornenie**, tlačidlo *Doplniť vodu* ho naplní. Bez vody sa zavlažovať nedá.
- Ďalšie upozornenia: suchá pôda, hrozba mrazu, prehriatie, zariadenie offline
- Simulovaný deň a noc (vonkajšia teplota a svetlo sa menia), vďaka tomu má zmysel kúrenie aj tienenie
- **Tlačidlo tmavého režimu** (voľba sa zapamätá v prehliadači, predvolene podľa systému)
- Graf vývoja teploty a stavové štítky (OK / Nízka / Vysoká)
- Stav zariadenia vo formáte **JSON** (zobrazenie aj načítanie s validáciou)
- Simulácia výpadku zariadenia (offline)
- Responzívny dizajn (počítač aj mobil), žiadne externé knižnice (vhodné pre malú pamäť ESP8266)

## Použité technológie

HTML, CSS, JavaScript · Node.js (server, testy) · GNU Make · Git/GitHub · GitHub Actions · PlatformIO (návrh nasadenia na ESP8266)

## Štruktúra projektu

```
├── data/                 webové súbory (nahrávajú sa do LittleFS)
│   ├── index.html        štruktúra stránky
│   ├── style.css         vzhľad
│   ├── logic.js          logika, simulácia, JSON (bez DOM)
│   └── app.js            prepojenie UI s logikou
├── scripts/              pomocné skripty (serve, build, clean, check)
├── tests/logic.test.js   automatizované testy
├── src/main.cpp          návrh firmvéru ESP8266
├── platformio.ini        konfigurácia PlatformIO
├── .github/workflows/    CI (GitHub Actions)
├── Makefile
└── docs/                 snímky obrazovky
```

## Inštalácia nástrojov

1. [Visual Studio Code](https://code.visualstudio.com) + rozšírenie **PlatformIO IDE**
2. [Git](https://git-scm.com/install/win)
3. [Node.js](https://nodejs.org) (LTS, verzia 18 alebo novšia)
4. GNU Make – Windows: `winget install ezwinports.make` (potom reštartujte VS Code); Linux/macOS je zvyčajne predinštalovaný

Overenie: `git --version`, `node --version`, `make --version`.

## Lokálne spustenie

```
git clone https://github.com/Rugie12/iot-dashboard.git
cd iot-dashboard
make run
```

Potom otvorte <http://localhost:8080>.

## Príkazy Makefile

| Príkaz | Funkcia |
| --- | --- |
| `make help` | zobrazí dostupné príkazy |
| `make run` | spustí lokálny webový server (port 8080) |
| `make check` | skontroluje syntax JS súborov, odkazy v HTML a párovanie značiek |
| `make test` | spustí automatizované testy |
| `make build` | skopíruje súbory z `data/` do `dist/` |
| `make clean` | odstráni `dist/` |

## Testovanie a CI

`make test` spustí 20 testov (`node:test`) nad `data/logic.js`: zmena stavu zariadenia, nastavenie hodnôt, **neplatné vstupy**, maximum 30 °C, rozsahy senzorov, všetky štyri automatiky, zásobník vody a upozornenia, JSON (platný aj neplatný), nedostupné zariadenie. Nie je potrebná doska ani zásah používateľa.

GitHub Actions (`.github/workflows/ci.yml`) sa spustí pri `push` a `pull_request` a vykoná: checkout → Node.js → `make check` → `make test` → `make build`. Pri zlyhaní ktoréhokoľvek kroku CI skončí neúspešne.

## Návrh prepojenia s ESP8266

1. `platformio.ini` je pripravený (`board_build.filesystem = littlefs`). Podľa dosky upravte `board`.
2. Skopírujte `src/secrets.h.example` na `src/secrets.h` a doplňte Wi-Fi (súbor je v `.gitignore`).
3. Webové súbory nahrajte: *PlatformIO → Upload Filesystem Image*, potom firmvér: *Upload*.
4. ESP8266 pridá endpointy `GET /api/state` (vráti JSON stavu) a `POST /api/command` (príkazy).
5. V `app.js` sa funkcia `readDevice()` nahradí volaním `fetch('/api/state')` a spracovaním cez `GreenhouseLogic.parseState()`. Formát JSON ostáva rovnaký ako v simulácii.

## Poznámky autora

*Lukáš Maximovič*

- **Prečo skleník:** Téma sa dá dobre simulovať bez dosky a má všetko, čo zadanie vyžaduje: viac meraných veličín, zariadenia, ktoré sa zapínajú a vypínajú, a nastaviteľnú hodnotu. Zároveň je dosť jednoduchá na to, aby sa vošla na malú dosku ESP8266.
- **Prečo max. 30 °C:** Nad 30 °C už majú rastliny problém, preto sa cieľová teplota nedá nastaviť vyššie. Rozsah kontroluje logika aj formulár.
- **Prečo automatika s prahmi:** Hodnoty ako 10 °C (mráz) alebo 30 °C (tienenie) sa líšia podľa plodiny, preto sú voľne nastaviteľné a zapnutie automatiky je voliteľné (on/off).
- **Kód je rozdelený** na logiku (`logic.js`) a zobrazenie (`app.js`). Logika nepozná prehliadač, a preto sa dá testovať automaticky aj bez dosky.
- **Do budúcna:** pripojiť reálne senzory a relé na ESP8266 a nahradiť simuláciu volaním `/api/state`. Dalo by sa pridať aj sledovanie živín (hnojenie) podobne ako zásobník vody.
