# Soloplan OrderImport / OrderImportPORTAL

## Schema-Varianten

| Schema | `erstelltviaVLBPortal` / `verzollungsauftrag` |
|--------|-----------------------------------------------|
| **OrderImportPORTAL** | erlaubt |
| **OrderImport** (Standard) | **verboten** → `NoAdditionalPropertiesAllowed` |

Portal: `SOLOPLAN_INCLUDE_PORTAL_FLAGS=false` lässt die Flags weg (Standard-Schema).

## actionAttribute

| Wert | Bedeutung |
|------|-----------|
| `Create` / `create` / `1` | Neu anlegen |
| `Update` / `update` / `2` | Bestehenden Auftrag aktualisieren |
| `UpdateOrCreate` / `updateorcreate` / `4` | Finden oder anlegen |
| `Delete` / `delete` / `3` | Löschen |

## Automate-Ordersuche (blockierend)

CarLo sucht den Auftrag vor dem Anlegen. Suchparameter je nach Payload:

- `Externe Nummer` (`order.externalNumber`)
- oder `Auftragsreferenz 1` (`order.orderReference1`)

Log bei jedem Create-Versuch bisher:

```
Processing import item with action Create on type Order
… Lookups OK …
WARNING - Suche war nicht erfolgreich für die Eigenschaft: Order …
ERROR - No success at processing file
```

`actionAttribute: Create` / `UpdateOrCreate` ändert das nicht: die Job-Identifikation
behandelt „nicht gefunden“ als Fehler.

**Pflicht in CarLo Automate:** Order-Suchfelder → bei nicht gefunden **anlegen**, nicht Fehler.

## Typen

- BP-`number` / `objectOwner.id`: integer
- keine `null`s; optionale Felder weglassen
- `additionalProperties: false` am Order

Portal-Mapper: `apps/api/src/integrations/soloplan-order.mapper.ts`
