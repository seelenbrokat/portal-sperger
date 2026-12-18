# Soloplan OrderImportPORTAL Schema

Das JSON-Schema (draft-04) für den Order-Import liegt bei Soloplan/CarLo Automate
(`OrderImportPORTAL`, File-API). Auszug der für Create/Update relevanten Regeln:

## actionAttribute

Am Order (und optional Consignment/Items):

| Wert | Bedeutung |
|------|-----------|
| `Create` / `create` / `1` | Neu anlegen |
| `Update` / `update` / `2` | Bestehenden Auftrag aktualisieren |
| `UpdateOrCreate` / `updateorcreate` / `4` | Finden oder anlegen |
| `Delete` / `delete` / `3` | Löschen |

Ohne `actionAttribute` defaultet der Automate-Job oft auf **Update** → Suche nach
`Externe Nummer` schlägt fehl → `No success at processing file`.

## Bekannter Automate-Fallstrick

Auch bei `actionAttribute: Create` loggt CarLo:

```
WARNING - Suche war nicht erfolgreich für die Eigenschaft: Order
  Suchparameter: Externe Nummer: VLB…
ERROR - No success at processing file
```

Das bedeutet: die **Identifikation/Suche** im Automate-Job behandelt „nicht gefunden“
als Fehler. In CarLo Automate prüfen:

1. Job OrderImport → Objekt Order → Suchfelder (Externe Nummer)
2. Verhalten bei nicht gefunden: **anlegen / Create**, nicht „Fehler“
3. Alternativ `actionAttribute: UpdateOrCreate` testen

## Typen

- `customer.number` / `masterDataBusinessPartner.number`: **integer** (nicht String)
- `objectOwner.id`: integer
- Keine `null`-Werte für String-Felder; fehlende optionale Felder weglassen
- `order` hat `additionalProperties: false` — keine Extra-Keys (kein `order.customFields`)

Portal-Mapper: `apps/api/src/integrations/soloplan-order.mapper.ts`
