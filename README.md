# StøtteSpor

Et internt fagsystem til bostøtte og botilbud på handicap- og socialområdet: borgerjournal, planlægning,
mål og handleplaner samt medicin, på dansk og engelsk.

> **Kun testdata.** Alle borgere, medarbejdere og læger i systemet er opdigtede. Brug ikke rigtige
> personoplysninger, før punkterne under [Før rigtige data](#før-rigtige-data) er på plads.

## Hvad kan den

- **Overblik:** dagens aftaler, mål med overskredet opfølgning, medicin der mangler at blive givet, og de
  seneste notater.
- **Borgerjournal:** stamdata, journalnotater (dagligt, trivsel, helbred, kontakt), observationer (søvn,
  mad, humør, smerte) og en aktivitetslog.
- **Mål og handleplaner:** mål, delmål og indsatser med status og opfølgningsdato, plus opfølgningsnotater.
- **Planlægning:** visning af ugen, dagen og "min dag" med besøg, møder og opkald pr. medarbejder.
- **Medicin:** faste doser og PN-medicin, døgnplan for i dag og i går, og registrering af "givet" eller
  "ikke givet" med begrundelse.
- **Roller:** medarbejder og leder. Kun ledere kan oprette borgere, ændre medicinlister og styre
  medarbejdere.

## Kom i gang

Kræver Node.js 22 eller nyere.

```bash
npm install
```

```bash
npm run dev
```

Åbn <http://localhost:5173>. API'et kører på port 3001.

Første gang lægges opdigtede testdata i en indbygget database i `.data/pglite`. Log ind med:

| Rolle | E-mail | Kodeord |
|---|---|---|
| Leder | `leder@eksempel.dk` | `StotteSpor2026` |
| Medarbejder | `mikkel@eksempel.dk` (også `sara@`, `jonas@`) | `StotteSpor2026` |

Slet mappen `.data` for at starte forfra med friske testdata.

## Test og byg

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run build
```

`npm run build` lægger frontenden i `dist/client` og serveren i `dist/server.js`. Testene kører mod en
database i hukommelsen og dækker blandt andet login, roller, CSRF, adgangslog og medicinregler.

## Drift

```bash
npm start
```

| Variabel | Betydning |
|---|---|
| `DATABASE_URL` | PostgreSQL-forbindelse. **Påkrævet** i produktion. TLS sættes i forbindelsesstrengen (`?sslmode=require`). |
| `PORT` | Port, standard `3001`. |
| `TRUST_PROXY` | Antal reverse proxies foran appen, fx `1`. Ikke sat betyder, at ingen proxy betros, så klienter ikke kan forfalske deres IP. |
| `STATIC_DIR` | Mappe med den byggede frontend, standard `dist/client`. |
| `DEMO_MODE` | `true` viser banneret "kun opdigtede data". Test-logins vises kun lokalt. |
| `DEMO_RESET` | `true` kører en demo med en database i hukommelsen: friske, opdigtede testdata ved hver start, og alt nulstilles ved genstart. Kræver `DEMO_PASSWORD` og må ikke kombineres med `DATABASE_URL`. |
| `DEMO_PASSWORD` | Kodeord til testbrugerne ved `DEMO_RESET`, eller når `npm run seed` køres med `NODE_ENV=production`. Mindst 10 tegn med bogstaver og tal. |

Testdata lægges kun ind automatisk uden for produktion. Vil du have testdata i en produktionsdatabase, fx til en demo:

```bash
NODE_ENV=production DATABASE_URL=... DEMO_PASSWORD=... npm run seed
```

## Demo i browseren

`npm run build:demo` bygger en demo, der kører helt i browseren, i `dist/demo`. De rigtige ruter fra
`server/routes` kører i siden oven på [pg-mem](https://github.com/oguimbal/pg-mem), en PostgreSQL-emulator i
hukommelsen. Der sendes intet til en server, og hver besøgende får sine egne, friske testdata. Alt nulstilles,
når siden genindlæses.

Demoen ligger på <https://stoettespor-browserdemo.onrender.com> (statisk side på Render, bygget fra `main`).

- Log ind med testbrugerne ovenfor. Kodeordet står i koden, så login er kun en del af demoen og ikke en
  adgangsbeskyttelse. Læg aldrig rigtige oplysninger i demoen.
- Demoen har ingen kodeordshashing: alle aktive brugere logger ind med demo-kodeordet, og man kan ikke
  skifte kodeord.
- Hosting kræver kun statiske filer. Buildet lægger en kopi af `index.html` som `404.html`, så direkte links
  virker på værter, der viser `404.html` for ukendte stier.
- `npm run test:demo` tester demoen. `npm test` kører alle tests.

Serverversionen med `DEMO_RESET=true` findes stadig, men den kræver mere hukommelse, end Renders
gratis-plan giver.

## Sikkerhed

- **Kodeord** hashes med scrypt. Kravet er mindst 10 tegn med både bogstaver og tal.
- **Sessioner:** tilfældigt token i en httpOnly-cookie med SameSite=Strict, og Secure i produktion. Kun
  tokenets hash gemmes. En session udløber efter 60 minutters inaktivitet og senest efter 12 timer.
- **Login-låsning:** en e-mail låses efter 5 fejl på 15 minutter, en IP efter 30. En ukendt e-mail tager
  lige så lang tid at afvise som en kendt.
- **CSRF:** alle ændringer kræver headeren `x-stoettespor: 1`.
- **Roller** tjekkes på serveren ved hver forespørgsel, ud fra databasen.
- **Adgangslog:** registrerer hvem der åbnede en journal, hvem der oprettede eller ændrede noget, samt
  logins. Kun ledere kan se, hvem der har åbnet en journal. Når et notat rettes, gemmes den tidligere
  tekst.
- **Headere:** streng Content-Security-Policy, ingen indlejring i frames, ingen referrer og `no-store` på
  API-svar.
- **Ingen CPR-numre** gemmes.

## Før rigtige data

Se [konsekvensanalysen (udkast)](docs/DPIA-udkast.md). Kort fortalt mangler:

- [ ] Afklaring af dataansvar og databehandleraftaler med kommunerne
- [ ] Hosting i EU/EØS med databehandleraftale, krypteret backup og en testet gendannelse
- [ ] To-faktor-login
- [ ] Opbevaringsperioder, sletning eller anonymisering og eksport til indsigtsanmodninger
- [ ] Oplysningstekst til borgere og pårørende
- [ ] Juridisk gennemgang af DPIA'en

## Teknik

React 19, Vite, TanStack Query og i18next i frontenden. Express 5, zod og PostgreSQL (eller den indbyggede
PGlite lokalt) i backenden. Tests med Vitest og Supertest.
