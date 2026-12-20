# Soloplan / CarLo – Portal-Mapping

Abgeleitet aus der laufenden Integration (`soloplan-order.mapper.ts`, `soloplan.service.ts`, `bord512-to-soloplan.ts`).  
Format: **Soloplan OrderImportPortalVLB v4** (File-API JSON), kein REST-OpenAPI.

> Keine offizielle Soloplan-Schnittstellenbeschreibung hinterlegt – dieses Mapping dokumentiert, was das Portal tatsächlich sendet/empfängt.

---

## 1. Kanäle

| Richtung | Kanal | Pfad / Endpoint | Inhalt |
|---|---|---|---|
| Portal → Soloplan | SFTP File-Pickup | `outbound/soloplan/orders/` | Create/Update Order JSON |
| Portal → Soloplan | SFTP | `outbound/soloplan/requests/` | WE-/Order-Anfragen (`we-request-….json`) |
| Portal → Soloplan | HTTP (optional) | `SOLOPLAN_BASE_URL` + API-Key | gleicher JSON-Body wie File |
| Soloplan → Portal | HTTP | `POST /api/integrations/soloplan/order-link` | Rückmeldung Auftragsnummer |
| Soloplan → Portal | SFTP | `inbound/soloplan/master-data/` | Business-Partner / Stammdaten |
| Partner → Portal → Soloplan | SFTP | `inbound/partner-orders/{user}/` → Outbound Orders | FORTRAS BORD512 → OrderImport JSON |
| Soloplan Spiegel | lokal | `integrations/soloplan/orders/out` + `archive/` | Kopie / Archiv der Outbound-Files |

Dateinamen:

| Typ | Muster |
|---|---|
| Create | `order-{externalNumber}.json` |
| Update | `order-{externalNumber}-update-{yyyyMMddTHHmmss}.json` |
| WE-Request | `we-request-{orderNumber}-{stamp}.json` |

`SOLOPLAN_FILE_FORMAT` steuert `order` (Default) vs. `consignment`.

---

## 2. JSON-Payload (Create)

```json
{
  "header": {
    "sendDate": "YYYY-MM-DDTHH:mm:ss",
    "exportItemReference": "<uuid>"
  },
  "order": [ { /* siehe §3 */ } ]
}
```

Bei Format `consignment`: statt `order` ein Array `consignment` mit denselben Sendungsobjekten.

---

## 3. Auftrag (`order[0]`)

| Soloplan-Feld | Portal-Quelle | Hinweis |
|---|---|---|
| `actionAttribute` | Create: `Create`/`create`/`1` · Update: `update` · ggf. `UpdateOrCreate` | Ohne Attribut oft Default=Update. Auch bei Create: Automate-Suche „Externe Nummer“ darf bei Nichtfinden nicht auf Fehler stehen (sonst WARN+ERROR trotz action Create). Schema: `docs/soloplan/` |
| `date` | `shipment.pickupDate` (Datum) | Fallback: heute |
| `orderDate` | jetzt | Datum |
| `objectOwner.id` | `SOLOPLAN_OBJECT_OWNER_ID` | Mandant in CarLo |
| `externalNumber` | `order.externalNumber` → sonst `reference` → `trackingNumber` | z. B. `VLB…` / `SP…` |
| `orderContext` | fest `0` | |
| `erstelltviaVLBPortal` | fest `true` | CF/Flag „aus Portal“ |
| `verzollungsauftrag` | `verzollungsauftrag` / `extras.verzollung` | Auftragsebene; **kein** `order.customFields` |
| `exportVLBPORTAL` | fest `true` (bei Portal-Flags) | CFBOOLEAN10 |
| `customer` | Frachtzahler bzw. Kunde → BP | siehe §5 |
| `consignments[]` | Sendungen des Auftrags | 1:n möglich |
| `documentData[]` | ausgewählte Docs (Create/Update) | Order und Consignment; ABL, AUFABL, RG, UNTER; bei Verzollung Create ohne Order-Docs |

---

## 4. Sendung (`consignments[]` / `consignment`)

| Soloplan-Feld | Portal-Quelle | Hinweis |
|---|---|---|
| `itemNumber` | Index (1…n) bzw. `soloplanConsignmentIndex` | |
| `externalNumber` | `reference` → `trackingNumber` | |
| `sender` | Default-Sender / Pickup / Kunde | siehe §6 |
| `receiver` | Delivery-Adresse | |
| `differentLoadingPoint` | Pickup, wenn Default-Sender gesetzt | sonst `{}` |
| `differentDeliveryPoint` | `{}` | |
| `consignmentItems[]` | Colli → Positionen → Fallback Colli-Summe | siehe §7 |
| `times.loadingDateStart/End` | `pickupDate` | ISO DateTime |
| `times.deliveryDateStart` | `deliveryDate` | |
| `times.deliveryDateEnd` | `deliveryDateEnd` → Start | |
| `quantity` | `packageCount` | |
| `weights.effectiveWeightInKilogram` | `weightKg` bzw. Summe Items | auch `carrierWeight…` |
| `dimensions.cubicMeter` | `volumeM3` | |
| `containsDangerousGoods` | `extras.gefahrgut` | |
| `customFields.consignmentReference2` | `deliveryCompany` | |
| `customFields.customBool10` | fest `true` | |
| `information.senderInfo1` | `extras.pickupNote` / `notes` | |
| `information.senderInfo2` | Delivery Firma-Land-PLZ-Ort | |
| `information.receiverInfo1` | Avis-Tel + `extras.deliveryNote` | |
| `information.info14` | Tracking-URL | `{APP_URL}/track?tn=…` |
| `documentData[]` | Base64-Docs | nur wenn vorhanden |
| `incoterms` / `deliveryTerms` / `paymentType`… | fest `0` / `false` / `{}` | Defaults |

### 4.1 Smart-Border / Verzollung (Consignment-Zusatz)

JSON-Property-Keys exakt so (CarLo: `NoAdditionalPropertiesAllowed` bei Title-Keys):

| Soloplan JSON-Key | Portal-Feld / extras |
|---|---|
| `kennzeichen` | `kennzeichen` |
| `kennzeichenAnhänger` | `kennzeichenAnhaenger` |
| `grenzübergang` | `grenzuebergang` |
| `zeitpunktanderGrenze` | `zeitpunktGrenze` / `zeitpunktanderGrenze` |
| `importeurVLBPortal` | `importeurVLBPortal` / `importeur` |
| `zAZVLBPortal` | `zAZVLBPortal` / `zazKonto` |
| `warenortVLBPortal` | `warenortVLBPortal` / `warenort` / `verzollungsort` |
| `telefon_Smartborder` | `telefonSmartborder` / `driverPhone` |
| `mailSmartborder` | `mailSmartborder` / `smartborderNotifyEmail` |
| `sMSSmartBorder` | `smsSmartBorder` / `smartborderSendSms` |

Verboten: Title-Keys (`Telefon_Smartborder` …), `order.customFields`, `null` bei String-Feldern, leeres `documentData: []`.

---

## 5. Business Partner (`customer` / `masterDataBusinessPartner`)

| Soloplan | Portal |
|---|---|
| `number` | `soloplanBusinessPartnerId` → sonst numerische `customerNumber` |
| `matchcode` | `matchcode` |
| `name1`…`name4` | `name` aufgeteilt, je max. 35 Zeichen |
| `phoneNumberHeadOffice` | `phone` |
| `valueAddedTaxNumber` | `vatId` |
| `vATIsoTwoCharacterCountryCode` | aus UID abgeleitet (E… → CH) |
| `senderReceiver` | fest `true` |
| `contactPersons[].itemNumber` | `soloplanContactNumber` / Index |
| `contactPersons[].firstName/lastName` | Kontakt |
| `contactPersons[].emailAddress` | `email` |
| `contactPersons[].telephone` | `phone` |

---

## 6. Adresspartei (`sender` / `receiver` / Loading-Point)

| Soloplan | Portal |
|---|---|
| `name1`…`name4` | Firmenname (split) |
| `street` / `houseNumber` | Straße getrennt von Hausnr. |
| `country` | ISO-2 (`A`→`AT`, `D`→`DE`) |
| `zipCode` | PLZ |
| `city1` | Ort |
| `masterDataBusinessPartner` | optional verknüpfter BP |

### Sender-Logik (Create)

| Fall | `sender` | `differentLoadingPoint` |
|---|---|---|
| Normal + Default-Sender | Sperger/Default-BP-Adresse | Pickup |
| Normal ohne Default-Sender | Pickup bzw. Kundenadresse | `{}` |
| Verzollung | Pickup (Formular-Absender) | `{}`, kein Default-Sender-BP |

Default-Sender aus Env: `SOLOPLAN_DEFAULT_SENDER_*` (BP, Matchcode, Name, Adresse).

---

## 7. Positionen (`consignmentItems[]`)

Priorität: **Colli (SSCC)** → **Positionen** → **eine Sammelzeile**.

| Soloplan | Portal |
|---|---|
| `itemNumber` | Colli-Nr. / Index |
| `quantity` / `articleQuantity` | Menge |
| `content1` | Inhalt / Warenbeschreibung |
| `packaging` | Verpackungscode (Default `KRT`) |
| `mark` | `reference` / `trackingNumber` |
| `weights.effectiveWeightInKilogram` | kg |
| `size.length/width/heightInMeters` | cm ÷ 100 |
| `dimensions.cubicMeter` | aus Maßen oder `volumeM3` |
| `ssccCurrents[].code` | SSCC |
| `dangerousGoods` / `hazardousMaterial` | Defaults aus |

### FORTRAS-Verpackung → Soloplan (`bord512-to-soloplan`)

| FORTRAS | Soloplan |
|---|---|
| PA / PAL / EP / EWP | EWP |
| KT / KRT / CT / PK / COL / BX | KRT |
| FA / FAE | FASS |
| sonst | Code oder `KRT` |

---

## 8. Dokumente

| Portal `DocumentType` | Soloplan `category` (Matchcode) |
|---|---|
| `ABLIEFERBELEG` | `ABL` |
| `POD` | `UNTER` |
| `LOADING_LIST` | `AUFTRAG` |
| `CMR` | `TDOK` |
| `CUSTOMS_PAPER` | `CHBEL` |
| `INVOICE` | `RG` |
| `LABEL` / `CUSTOMER_UPLOAD` / `OTHER` | `INFO` |

`documentData[]`: `{ name, category, content }` mit Base64.

**Update-Payload** (Docs nach Create): Soloplan-Auftragsnummer + Sendungs-`itemNumber` + `documentData` – **keine** `externalNumber`, keine Adress-/Warenfelder.

```json
{
  "header": { "sendDate": "…", "exportItemReference": "…" },
  "order": [{
    "actionAttribute": "update",
    "number": 454144,
    "documentData": [ /* ABL, UNTER, AUFABL, RG, CHBEL */ ],
    "consignments": [{
      "itemNumber": 1,
      "actionAttribute": "update",
      "documentData": [ /* … */ ]
    }]
  }]
}
```

---

## 9. Rückkanal: Order-Link

`POST /api/integrations/soloplan/order-link`

| Eingabe | Bedeutung |
|---|---|
| `externalNumber` | Portal-/VLB-Externnummer |
| `orderNumber` / `number` | Soloplan-Auftragsnummer (> 0) |
| `consignmentNumber` | optional, Default 1 |

Auch Soloplan-`normalOrder[]`-Form wird akzeptiert. Speichert `soloplanRef` am Auftrag/Sendung.

---

## 10. Identitäten & Nummern

| Begriff | Bedeutung |
|---|---|
| Portal-Tracking | `SP…` (früher `WOG…`) |
| Externe Auftragsnr. | oft `VLB…` (`order.externalNumber`) |
| Soloplan Order `number` | interne CarLo-Auftragsnummer (nur Ziffern in `soloplanRef`) |
| Soloplan Consignment `itemNumber` | Sendungsindex innerhalb des Auftrags |
| Mandant | `objectOwner.id` |

---

## 11. Quellcode

| Datei | Rolle |
|---|---|
| `apps/api/src/integrations/soloplan-order.mapper.ts` | Feldmapping Create/Update |
| `apps/api/src/integrations/soloplan.service.ts` | Export, SFTP, Docs, Verzollung |
| `apps/api/src/integrations/soloplan-order-link.controller.ts` | Rückmeldung Auftragsnr. |
| `apps/api/src/integrations/fortras/bord512-to-soloplan.ts` | Partner BORD512 → Order JSON |
| `apps/api/src/integrations/master-data.service.ts` | Inbound Stammdaten |
| `apps/api/src/integrations/wareneingang.service.ts` | WE-Inbound inkl. Tracking |
