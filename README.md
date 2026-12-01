# fitness

---

## 🆕 Szerver, adatbázis, értesítések, vezetett edzés

### Indítás (adatbázissal)
```bash
node server/server.js        # Node.js 22.13+ szükséges, nincs npm install
# majd: http://localhost:3000
```
- **Adatbázis:** SQLite (`data/fitness.db`, a séma: `server/schema.sql`). Fiókok (scrypt-hash), felhasználói adatok, edzések, csoportok, értesítések, push-feliratkozások.
- **Szerver nélkül is megy:** ha az oldalt fájlként nyitod meg (`file://`), minden helyben, LocalStorage-ban működik, mint eddig.
- **Offline-first:** a szerveres módban is a LocalStorage a gyors gyorsítótár, a `sync.js` a háttérben egyezteti. Ha a szerver nem érhető el, nem vész el semmi, később feltöltődik.
- **Régi fiókok:** ha korábban csak helyben regisztráltál, az első bejelentkezéskor a fiók és az adataid automatikusan átkerülnek a szerverre.
- **Külön szerver:** `config.js` → `API_URL: 'https://sajat-szerver.hu'` (a szerveren: `FP_CORS_ORIGIN`). Környezeti változók: `PORT`, `FP_DATA_DIR`, `FP_DB`, `FP_VAPID_SUBJECT`.
- **Teszt:** `node server/test.js` (24 ellenőrzés az API-ra).

### Fájlok
| Fájl | Szerep |
|---|---|
| `server/server.js` | HTTP API + statikus fájlok + emlékeztető-ütemező + Web Push |
| `server/schema.sql` | adatbázis-séma |
| `sync.js` | kliens szinkron (fiók, adatok, csoportok, értesítések lekérése) |
| `merge.js` | csoportok összefésülése (kliens és szerver közös kódja) |
| `notify.js` | értesítési központ (csengő), engedélykérés, push-feliratkozás, emlékeztető |
| `sw.js` | service worker: háttér-értesítések |
| `workout-player.js` | vezetett edzéslejátszó |

### Értesítések
A csengő ikon mögött értesítési központ van (jelvénnyel). Itt kapcsolható be a böngésző-értesítés, az edzés-emlékeztető (idő + napok) és a hang. Értesítést kapsz: pihenőidő végén (ha másik lapon vagy), edzésidőben, és a csoportodról (valaki elindította/befejezte az edzést, üzenet, szurkolás, új tag).
- **Háttér-értesítés (zárt alkalmazásnál)** Web Push-sal megy: HTTPS vagy `localhost` kell hozzá, és be kell jelentkezned szerveres módban. iPhone-on a push csak a kezdőképernyőre tett (PWA) alkalmazásnál működik.
- A push üres jelzést küld, a tartalmat a service worker kéri le (nincs titkosított payload, ezért nincs szükség külső könyvtárra).

### Vezetett edzés
Indítás → 3-2-1 + bemelegítési tanács → gyakorlatonként sorozatok technikai tippel → pihenő-visszaszámlálás (hang az utolsó 3 mp-ben, rezgés, opcionális **hangos felolvasás**) → idő alapú gyakorlatoknál (pl. „15 perc”) időzítő → összegzés. A képernyő ébren marad, a megszakadt edzés folytatható (újratöltés után is).

### Csoportok
- Meghívókóddal bárhonnan csatlakozni lehet (a szerver keresi meg a csoportot), az egyéni edzésterv a csoporttal együtt utazik.
- **„Most edznek”** sáv: a csoporttársak látják, ki edz éppen és hol tart.
- A rangsor a többiek adatait a csoport összesítőjéből veszi (csak nyilvános profilnál), „✔ ma edzett” jelvénnyel.
- Az alapító eltávolíthat tagot; a kilépés/eltávolítás nem veszik el több eszköz között sem.

---

## Újdonságok (2. kör)

- **Csoport terve az Edzés fülön:** ha csoportban vagy, a tervek tetején kiemelve látod a csoport közös tervét (heti beosztás, mai edzés, „Mai edzés indítása”).
- **Kalória a csoportban:** a „Kalória ma” kártya mutatja, ki mennyit vitt be a napi keretéből, 7 napos átlaggal és mini grafikonnal. Csak azoké látszik, akik megosztják (Profil → Beállítások → „Kalória megosztása a csoporttal”).
- **Csatlakozás más edzéséhez:** a „Most edznek” sávban és az Edzés fülön a „Csatlakozom” gombbal beszállhatsz egy csoporttárs edzésébe. A lejátszóban látjátok egymás haladását („Veled edz”), a társad pedig értesítést kap.
- **Mozgó gyakorlat-bemutató:** 15 gyakorlattípushoz (guggolás, fekvenyomás, felhúzás, evezés, vállnyomás, húzódzkodás, bicepsz, tricepsz, kitörés, vádli, plank, felülés, fekvőtámasz, oldalemelés, kardió, mobilitás) vektoros animáció mutatja a kiinduló és a végpozíciót. Pihenő alatt a következő gyakorlat előnézete látszik. Kikapcsolható a Megjelenés panelen; csökkentett mozgásnál két álló kép jelenik meg.
- **Új megjelenés + testreszabás:** a palette ikonnál (a csengő mellett) állítható a téma (világos/sötét/automatikus), a hangsúlyszín (8 előre beállított + egyéni), a háttér tónusa, lekerekítés, kártyastílus, sűrűség, betűtípus, betűméret, animációk és a csoportoldal szekciói. A beállítások szerverrel szinkronizálódnak.
- Új fájlok: `exercise-anim.js`, `theme.css`, `theme.js`.
