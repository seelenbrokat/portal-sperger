# AUFCTW → Soloplan (OrderImportPortalVLB v4)

Mapping der **CT-Transportdatenschnittstelle AUFCTW** (TMS-Handbuch 2025) auf das Soloplan/CarLo File-API-Format, das das Portal bereits exportiert (`soloplan-order.mapper.ts`).

Quellen:

- `TMS-Handbuch_AUFCTW_DE_2025.pdf`
- Beispiele unter `samples/`
- Soloplan-Zielfelder: `docs/SOLOPLAN_MAPPING.md`

Format AUFCTW: TSV (Tab) oder Semikolon; eine Datei = `KOPF` + 1…n Sendungen (`SEND`…`ENDE`).

---

## 1. Segmente → Soloplan-Struktur

| AUFCTW | Pflicht | Soloplan-Ziel |
|---|---|---|
| `KOPF` | ja | Datei-Kontext; Mandant → Partner/BP-Lookup (nicht direkt im Order-JSON) |
| `SEND` | ja | `order[0]` + `consignments[0]` Kopf |
| `ADRE` ABSE | ja | `consignment.sender` (+ optional `masterDataBusinessPartner`) |
| `ADRE` EMPF | ja | `consignment.receiver` |
| `ADRE` ABSN | nein | neutrale Absenderadresse → oft `sender` ohne BP / Info-Feld |
| `ADRE` FAKT | nein | `order.customer` (Frachtzahler), nur nach Absprache |
| `SZEI` | ja | `consignmentItems[]` |
| `SSCC` | ja* | `consignmentItems[].ssccCurrents[].code` (*Handbuch: obligatorisch für Tracking) |
| `SZEU` | nein | derzeit ungenutzt; ggf. Unterpositionen ignorieren oder flatten |
| `ZUSA` | nein | Zusatzleistung → `information` / Custom-Notes (kein 1:1 Soloplan-Feld) |
| `AKTI` | nein | Aktivitätencode → Notes / Partner-Service |
| `ADRS` | nein | Gefahrgut → `containsDangerousGoods` + Dangerous-Goods-Block (erweitert) |
| `ENDE` | ja | Validierung: Anzahl Sendungen |

Outbound-Datei wie Portal-Standard: `order-{externalNumber}.json`.

---

## 2. KOPF

| # | AUFCTW | Soloplan / Portal |
|---|---|---|
| 2 | Mandant / Kundennummer CT | Partner-Identifikation → `order.customer.number` / Portal-Kunde |
| 3 | Versandniederlassung CT | Mandanten-/Depot-Hinweis; ggf. `objectOwner.id` nur wenn vereinbart |
| 4 | Empfänger NL / Dritte | selten; ggf. Routing-Info |

Beispiele: `101455`, `176443`, `785380`, `104870`, `792180`.

---

## 3. SEND → Auftrag & Sendung

| # | AUFCTW | Soloplan |
|---|---|---|
| 2 | Sendungsnummer | oft leer in Samples; Fallback Laufnr. aus Dateiname `AUFCTW_{n}` |
| 3 | Referenz Kunde 1 | `order.externalNumber` **und** `consignment.externalNumber` (Primär) |
| 4–6 | Tauschpaletten/-rahmen/-deckel | `information.senderInfo*` / Lademittel-Hinweis (kein Standard-Order-Feld) |
| 7 | Auftragsart | Mapping-Tabelle partnerindividuell (100/110/112/500 …) → Service/Produkt |
| 8 | Bruttomasse begrenzte Mengen (DG) | Gefahrgut-Kontext / LQ |
| 9 | Referenz Kunde 2 | `customFields` / zweite Referenz (`info*`) |
| 10 | Referenz Kunde 3 | weitere Referenz |
| 13 | Zusatzreferenz 2 | weitere Referenz |
| 14 | Original-Sendungsnr. 13-stellig | Tracking-Hilfsnr. / `mark` |

**externalNumber-Regel (Vorschlag):**

1. `SEND.3` Referenz Kunde 1, sonst  
2. `SEND.9` / `SEND.10`, sonst  
3. Dateiname-Nummer `AUFCTW_{id}`

Portal-Tracking (`SP…`) wird beim Import neu vergeben; AUFCTW-Referenz bleibt als `reference` / Soloplan `externalNumber`.

---

## 4. ADRE → Adressparteien

| AUFCTW | Soloplan |
|---|---|
| Bezeichner `ABSE` | `sender` |
| Bezeichner `EMPF` | `receiver` |
| Bezeichner `ABSN` | alternative Absenderdarstellung (neutral); BP weglassen |
| Bezeichner `FAKT` | `order.customer` (Frachtzahler) |
| Name 1–3 | `name1`…`name3` (max. 35; Portal-Splitter `splitSoloplanNames`) |
| Adresse 1–2 | `street` (+ `houseNumber` via `splitStreet`) |
| Land | `country` (ISO-2; `CH`/`DE`/`GB` …) |
| PLZ | `zipCode` |
| Ort | `city1` |
| Datum Termin (`TTMMJJJJ`) | ABSE → `times.loadingDate*`; EMPF → `times.deliveryDate*` |
| Zeit von/bis | in DateTime übernehmen (HHMM → Stunden/Minuten) |
| Instruktionen 1–6 | `information.senderInfo*` / `receiverInfo*` |
| Nummer/Art/Kontakt Avis | `receiverInfo1` + Portal `deliveryAvisPhone` |
| Telefon / Mobile / E-Mail | Kontakt / Avis; EMPF-Tel → Avis |

### Datumsbeispiel

`02122026` + `von` `0800` `bis` `1600` → `2026-12-02T08:00:00` / `2026-12-02T16:00:00`.

---

## 5. SZEI + SSCC → consignmentItems

| AUFCTW SZEI | Soloplan Item |
|---|---|
| Zeilennummer | `itemNumber` |
| Anzahl | `quantity` / `articleQuantity` |
| Gebindeart | `packaging` (siehe §6) |
| Warenbezeichnung | `content1` |
| Gewicht kg | `weights.effectiveWeightInKilogram` (+ carrier) |
| L/B/H cm | `size.length/width/heightInMeters` (= cm/100) |
| Volumen/Fläche | bei Einheit `m3`/`M3`/`LDM` → `dimensions.cubicMeter` bzw. Lademeter-Hinweis |
| Einheit | steuert Interpretation Feld 10 |

| AUFCTW SSCC | Soloplan |
|---|---|
| Zeilennummer | Zuordnung zur SZEI-Zeile |
| SSCC/HU | `ssccCurrents: [{ code }]` |

Mehrere `SSCC`-Zeilen zur gleichen SZEI-Zeile (Beispiel Mars/Celebrations): entweder

- **A)** ein Item mit mehreren `ssccCurrents`, oder  
- **B)** je SSCC ein Item mit `quantity=1` (besser für Scanning) — **Empfehlung B**, analog Portal-Colli.

Gesamt: `consignment.quantity` = Summe Stück; `weights` = Summe kg.

---

## 6. Gebinde AUFCTW → Soloplan packaging

| AUFCTW | Soloplan | Hinweis |
|---|---|---|
| EUR / EU1 / EU2 / EU3 / Europal. / EWP | `EWP` | Europalette / Einweg |
| KRT / COL / PKT / KT | `KRT` | Karton/Colli/Paket |
| FAS / FAS. | `FASS` | Fass |
| KAN | `KAN` oder `FASS` | Kanister (Gefahrgut-Samples) |
| STK / PCE | `STK` | Stück |
| BID / BUN / CON / KIS / KRO / OFF / ROL / SAC / VER | Code 1:1 | Handbuch-Liste |
| sonst | unverändert / `KRT` | Fallback |

---

## 7. ADRS (Gefahrgut) → Soloplan

| AUFCTW | Soloplan / Verhalten |
|---|---|
| vorhanden | `containsDangerousGoods: true` |
| UN-Nummer | Dangerous-Goods / ADR-Struktur (CarLo-Felder partnerseitig klären) |
| Benennung, Klasse, VG | ADR-Textfelder |
| Menge + Einheit (KG/L) | Mengen |
| Limited Quantities | `dangerousGoods.limitedAmount` |
| Umweltgefährdend J/N | `dangerousGoods.areDangerToEnvironment` |
| Gebinde ADRS | Verpackung DG |

Portal-Mapper setzt heute nur Defaults auf Item-Ebene; ADRS braucht eine **erweiterte** Abbildung (noch nicht 1:1 im Create-Payload).

---

## 8. ZUSA / AKTI

| Code (Handbuch) | Bedeutung | Soloplan-Vorschlag |
|---|---|---|
| 01 | Versicherung | Note / Zusatzleistungstext |
| 02 | Etagenlieferung | `receiverInfo*` |
| 03 | Nachnahme | Note + Betrag/Währung |
| 04 | Geleitschein | Note |
| 05 | Transit | Note |
| 06 | Airport | Note |

Kein festes OrderImport-Feld — in `information.*` oder Portal-`extras` ablegen.

---

## 9. Vorgeschlagenes OrderImport JSON (Skizze)

```json
{
  "header": {
    "sendDate": "2026-12-02T21:00:00",
    "exportItemReference": "<uuid>"
  },
  "order": [{
    "date": "2026-12-02",
    "externalNumber": "<SEND.Referenz1>",
    "orderContext": 0,
    "orderDate": "2026-12-02",
    "erstelltviaVLBPortal": true,
    "verzollungsauftrag": false,
    "customer": { "number": "<aus KOPF.Mandant/Partner-BP>", "name1": "…" },
    "consignments": [{
      "itemNumber": 1,
      "externalNumber": "<SEND.Referenz1>",
      "sender": { "name1": "…", "street": "…", "country": "CH", "zipCode": "…", "city1": "…" },
      "receiver": { "name1": "…", "street": "…", "country": "CH", "zipCode": "…", "city1": "…" },
      "times": {
        "loadingDateStart": "…",
        "loadingDateEnd": "…",
        "deliveryDateStart": "…",
        "deliveryDateEnd": "…"
      },
      "information": {
        "receiverInfo1": "<Avis / Instruktionen>"
      },
      "consignmentItems": [
        {
          "itemNumber": 1,
          "quantity": 1,
          "content1": "…",
          "packaging": "EWP",
          "weights": { "effectiveWeightInKilogram": 113 },
          "size": { "lengthInMeters": 1.2, "widthInMeters": 0.8 },
          "ssccCurrents": [{ "code": "3037930228" }]
        }
      ]
    }]
  }]
}
```

---

## 10. Beispiel-Abgleich (Samples)

| Datei | KOPF-Mandant | Referenz | Besonderheit |
|---|---|---|---|
| `AUFCTW_33917657` | 101455 | `03/2425097-33236` | 2× EUR + SSCC, EMPF-Avis |
| `AUFCTW_33920945` | 792180 | `571414` | EU2, 250 kg, ohne SSCC |
| `AUFCTW_33920916` | 176443 | `SH000023631` | 4× KAN + 2× ADRS (UN 1805/3266) |
| `AUFCTW_33929082` | 785380 | `246749.1.555112` | Europal. + viele SSCC/Zeile, LDM |
| `AUFCTW_33931553` | 104870 | `S2606226666` | ABSN (Aston Martin), PCE, Zeitfenster |

---

## 11. Offene Punkte (vor Produktiv-Import)

1. Mandant (`KOPF.2`) → Soloplan-BP-Nummer (Stammdaten-Tabelle).  
2. Auftragsarten (`SEND.7`: 100/110/112/500 …) → Soloplan-Produkt/Service.  
3. Gefahrgut `ADRS` → konkrete CarLo Dangerous-Goods-Properties.  
4. Lademeter (`LDM`) vs. m³ in Soloplan-Dimensionen.  
5. Fehlende SSCC (Sample 33920945): CT verlangt SSCC – Import-Policy (ablehnen vs. Portal-SSCC erzeugen).  
6. Trennzeichen: Samples = Tab; Handbuch-Beispiel = `;` — Parser muss beides können.

---

## 12. Bezug Portal-Code

| Baustein | Datei |
|---|---|
| Soloplan Create/Update | `apps/api/src/integrations/soloplan-order.mapper.ts` |
| Analog-Parser (FORTRAS) | `apps/api/src/integrations/fortras/bord512-to-soloplan.ts` |
| Partner-Inbound-Pipeline | `apps/api/src/integrations/partner-orders-inbound.service.ts` |

Nächster Implementierungsschritt: `aufctw.parser.ts` + `aufctw-to-soloplan.ts` nach dem BORD512-Muster, Ablage unter `inbound/partner-orders/{user}/`.
