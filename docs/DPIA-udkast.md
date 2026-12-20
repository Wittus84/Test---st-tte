> **UDKAST – arbejdsdokument, ikke juridisk rådgivning.** Udarbejdet med AI-hjælp som grundlag for en
> samtale med en jurist eller DPO. Alle lovhenvisninger er mærket `[modelviden – verificér]` og er ikke
> slået op i en retskilde. Tjek dem før dokumentet bruges.

# Konsekvensanalyse (DPIA): StøtteSpor

**Udarbejdet:** 20. december 2026 | **Status:** UDKAST
**Produktejer:** virksomhedens ledelse (dataansvarlig) | **Privatlivsgennemgang:** endnu ikke tildelt

Ingen tidligere triage eller konsekvensanalyse af denne behandling findes. Dette er en kold start.

---

## Resumé

StøtteSpor er et internt fagsystem til journal, planlægning, mål og medicin for borgere, der modtager
bostøtte eller bor på botilbud. Systemet behandler helbredsoplysninger og oplysninger om sociale forhold
om en sårbar gruppe. En konsekvensanalyse er derfor efter alt at dømme **påkrævet**, før der kommer rigtige
data i systemet. I dag indeholder systemet kun opdigtede testdata og kører kun lokalt.

**Samlet risiko (forslag, skal sættes af den ansvarlige):** 🟠 Høj før afbødning, 🟡 Middel efter de
betingelser, der er listet i afsnit 7.

---

## 0. Er en DPIA nødvendig?

Ja, med stor sandsynlighed:

- Art. 35, stk. 1 kræver en DPIA, når behandlingen sandsynligvis indebærer en høj risiko
  `[modelviden – verificér]`. Behandlingen her rammer flere af EDPB's kriterier (WP248 rev.01):
  - følsomme oplysninger (art. 9: helbred)
  - sårbare registrerede (voksne med handicap)
  - systematisk behandling over tid
  - mange medarbejdere har adgang

  To eller flere kriterier peger normalt på, at en DPIA er påkrævet `[modelviden – verificér]`.
- Datatilsynet har offentliggjort en liste over behandlinger, der altid kræver en DPIA. Listen bør tjekkes
  for punkter om helbredsoplysninger om sårbare personer `[modelviden – verificér]`.

**Afklaring nødvendig:** Er virksomheden *selv* dataansvarlig, fordi den er en privat leverandør med egen
myndighed over journalføringen? Eller er den *databehandler* for en kommune? Det afgør, hvem der skal lave
DPIA'en, og om der skal være en databehandleraftale med kommunen.

## 1. Beskrivelse af behandlingen

**Hvad:** Medarbejdere fører journal, registrerer observationer, følger mål og handleplaner, planlægger
besøg og registrerer medicin, der er givet eller ikke givet.

**Datakategorier:**

| Kategori | Felter i systemet | Art. 9? |
|---|---|---|
| Identitet | navn, fødselsdato, adresse | nej |
| Pårørende | navn, relation og telefon i fritekst (`contacts`) | nej, men tredjepersoner |
| Indsats | ydelse (fx §85/§107), støttetype, kontaktperson | sociale forhold (følsomt i praksis) |
| Journalnotater | fritekst, kategori (dagligt, trivsel, helbred, kontakt) | **ja**, helbred |
| Observationer | søvn, mad, humør, smerte og andet med niveau og tekst | **ja**, helbred |
| Mål og handleplaner | mål, delmål, indsatser, status, opfølgningsdato | sociale forhold, ofte helbred |
| Medicin | præparat, styrke, dosis, tidspunkter, ordinerende læge | **ja**, helbred |
| Medicinregistrering | givet/ikke givet, begrundelse, tidspunkt, medarbejder | **ja**, helbred |
| Aftaler | tidspunkt, type, borger, medarbejder | nej |
| Medarbejdere | navn, e-mail, titel, rolle, kodeords-hash | nej |
| Adgangslog | hvem der så, oprettede eller ændrede hvad og hvornår, IP-adresse | nej (men om medarbejdere) |

**CPR-nummer:** registreres ikke. Det er et bevidst valg.

**Registrerede:** borgere (voksne med handicap), deres pårørende og medarbejdere.

**Formål:** dokumentation af den sociale indsats, kontinuitet mellem medarbejdere, sikker
medicinhåndtering og opfølgning på mål.

**Ny indsamling?** Oplysningerne findes allerede i dag i andre systemer eller på papir. StøtteSpor samler
dem ét sted.

## 2. Behandlingsgrundlag

| Formål | Grundlag (forslag) | Noter |
|---|---|---|
| Journalføring af den sociale indsats | Art. 6(1)(c)/(e) + art. 9(2)(b)/(h) | Afhænger af, om virksomheden handler som myndighed/leverandør efter serviceloven. Notatpligt for leverandører bør afklares `[modelviden – verificér]` |
| Medicinhåndtering | Art. 9(2)(h) | Medicinhåndtering på botilbud er reguleret; tjek krav til dokumentation `[modelviden – verificér]` |
| Pårørendes kontaktoplysninger | Art. 6(1)(f) eller (e) | Kun nødvendige oplysninger. Overvej at informere pårørende |
| Adgangslog | Art. 6(1)(c)/(f) og art. 32 | Logning af opslag i følsomme oplysninger er en forventet sikkerhedsforanstaltning |
| Medarbejderkonti | Art. 6(1)(b)/(f) | Ansættelsesforholdet |

Databeskyttelseslovens § 7 (helbred) og § 8 (strafbare forhold) bør gennemgås. Systemet har ikke felter til
strafbare forhold, men de kan havne i fritekst `[modelviden – verificér]`.

**Bemærk:** Den lovgivning, der regulerer indsatser for voksne med handicap, er under omlægning. Kontroller,
hvilke paragraffer der gælder på datoen for idriftsættelse `[modelviden – verificér]`.

## 3. Dataflow

**Indsamling:** Medarbejdere taster ind i webappen. Der er ingen import og ingen integrationer.

**Opbevaring:** PostgreSQL. Hosting er **ikke valgt**: i dag lokal PGlite med testdata.

**Adgang:**
- Login med e-mail og kodeord.
- Sessioner er knyttet til en httpOnly-cookie og udløber efter 60 minutters inaktivitet eller 12 timer.
- To roller:
  - *Medarbejder:* ser alle aktive borgere og kan skrive notater, observationer og medicinregistreringer.
  - *Leder:* kan desuden oprette borgere, ændre medicinlister, styre medarbejdere og se, hvem der har set en
    journal.

**Deling:** Ingen tredjeparter i appen. Hostingleverandøren bliver databehandler.

**Sletning og opbevaring:** **Ikke implementeret.** Borgere kan sættes inaktive, men intet slettes
automatisk.

## 4. Overensstemmelse med privatlivspolitik

Der er ikke oplyst nogen privatlivspolitik eller oplysningstekst. **Gap:** Borgere (og pårørende) skal
informeres efter art. 13/14. Der skal skrives en oplysningstekst, før der kommer rigtige data i systemet.

## 5. Risici og afbødning

| # | Risiko (knyttet til designet) | Sandsynl. | Konsekvens | Afbødning | Status | Ejer |
|---|---|---|---|---|---|---|
| 1 | **Alle medarbejdere ser alle borgere.** En medarbejder, der ikke har noget med borgeren at gøre, kan læse helbredsnotater. Det strider mod dataminimering og "need to know". | M | H | Opslag logges og kan ses af ledere (✔). Overvej at begrænse adgangen til borgere i egen enhed eller kontaktpersonsgruppe, og lav stikprøvekontrol af loggen. | Delvist | Ledelse + udvikler |
| 2 | **Kun kodeord ved login.** Et lækket eller genbrugt kodeord giver fuld adgang til følsomme data, også hjemmefra. | M | H | Kodeordskrav, låsning efter 5 fejl og sessionsudløb (✔). **To-faktor-login (MFA) mangler** og bør være krav før produktion. | Gap | Udvikler |
| 3 | **Ingen sletning.** Journaler for borgere, der er fraflyttet, bliver liggende for evigt. | H | M | Fastlæg opbevaringsperiode, fx efter arkiv- og forvaltningsregler. Byg sletning eller anonymisering, og lav overdragelse til kommunen ved ophør. | Gap | Ledelse + udvikler |
| 4 | **Hosting og backup er ikke valgt.** Forkert valg kan give overførsel til tredjeland, og manglende backup kan betyde tab af medicinhistorik. | M | H | Vælg hosting i EU/EØS med databehandleraftale og krypteret backup, og test gendannelse. | Gap | Ledelse |
| 5 | **Fritekst.** Notater kan indeholde mere end nødvendigt, fx oplysninger om tredjepersoner eller strafbare forhold. | M | M | Instruks og skrivevejledning til medarbejdere. Ændringer af notater gemmes med tidligere tekst (✔). | Planlagt | Ledelse |

**Restrisiko efter afbødning:** Middel, hvis betingelserne i afsnit 7 opfyldes.

**Allerede indbygget:**
- kodeord hashes med scrypt
- sessionstokens gemmes kun som hash
- CSRF-beskyttelse
- streng Content-Security-Policy
- låsning af login
- adgangslog med visninger, ændringer og logins
- tidligere notattekst gemmes ved rettelser
- en medarbejder kan ikke rette andres notater
- ingen CPR-numre

## 6. Den registreredes rettigheder

| Rettighed | Kan udøves i dag? | Hvordan / gap |
|---|---|---|
| Indsigt (art. 15) | Delvist | En leder kan se alle data i appen. Der er **ingen eksportfunktion** til en samlet udskrift. |
| Berigtigelse (art. 16) | Ja | Stamdata kan rettes. Notater rettes af forfatteren, og den gamle tekst logges. |
| Sletning (art. 17) | Nej | Kun inaktivering. Sletning kan være begrænset af notatpligt; afklar dette. |
| Begrænsning (art. 18) | Delvist | Inaktivering skjuler borgeren fra lister. |
| Dataportabilitet (art. 20) | Formentlig ikke relevant | Gælder ikke ved behandling som offentlig myndighed `[modelviden – verificér]`. |
| Indsigelse (art. 21) | Manuelt | Håndteres af ledelsen. |

## 7. Anbefaling

**GODKENDT MED BETINGELSER** (forslag). Brug med testdata er i orden. Rigtige data kræver, at følgende er på
plads:

- [ ] Afklar rollen som dataansvarlig eller databehandler i forhold til kommunerne, og indgå de nødvendige
      aftaler. *Ejer: ledelse.*
- [ ] Vælg hosting i EU/EØS med databehandleraftale, kryptering og backup, og test en gendannelse.
      *Ejer: ledelse.*
- [ ] Indfør to-faktor-login for alle brugere. *Ejer: udvikler.*
- [ ] Fastlæg opbevaringsperioder, og byg sletning eller anonymisering samt eksport til indsigt.
      *Ejer: ledelse + udvikler.*
- [ ] Beslut om adgang skal begrænses til egen enhed, og indfør ellers fast stikprøvekontrol af
      adgangsloggen. *Ejer: ledelse.*
- [ ] Skriv oplysningstekst til borgere og pårørende (art. 13/14). *Ejer: ledelse.*
- [ ] Få DPIA'en gennemgået af en jurist eller DPO, og verificér alle henvisninger mærket
      `[modelviden – verificér]`. *Ejer: ledelse.*

**Underskrift:** ___________________ (dato) ___________

---

## Næste skridt (vælg ét)

1. **Få henvisningerne verificeret:** slå art. 35, Datatilsynets DPIA-liste og reglerne for notatpligt og
   medicinhåndtering op i primære kilder.
2. **Afklar dataansvaret** med de kommuner, I leverer til. Det ændrer afsnit 0 og 2.
3. **Byg de manglende kontroller** (2FA, sletning, eksport) og opdater afsnit 5 og 6.
4. **Tal med en jurist eller DPO** og tag dette udkast med som grundlag.
