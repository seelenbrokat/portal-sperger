# Soloplan Order-Import (CarLo)

API-Konfigurationen (lokal hochgeladen; große XML nicht im Repo wegen Scanner/`IsR`…-Feldern):

- **`SoloplanOrderImportPortalVLB-v4`** — **dieses Interface nutzen** (Zip: Schema + Doc + XML)
- `SoloplanOrderImportPORTAL_v6_….xml` — Vorgänger mit Kennzeichen/Grenze-Feldern
- `SoloplanOrderImport_v3_….xml` — Standard-Import, **nicht** fuer Portal-Creates

Schema-Referenz im Repo: `Schema/SoloplanOrderImportPortalVLB-v4_Order_schema.json`

## Welches Interface?

| | **PortalVLB v4** | **PORTAL v6** | **OrderImport v3** |
|--|-----------------|---------------|---------------------|
| Name | `SoloplanOrderImportPortalVLB` | `SoloplanOrderImportPORTAL` | `SoloplanOrderImport` |
| Version | `v4` | `v6` | `v3` |
| Order | Read Create Update | Read Create Update | Read Create Update |
| Consignment (Hauptobjekt) | **nur Lesen** | Lesen/Anlegen/Ändern | **nur Lesen** |
| `erstelltviaVLBPortal` / `verzollungsauftrag` | ja | ja | **nein** |
| `exportVLBPORTAL` | ja (CFBOOLEAN10) | nein | nein |
| SmartBorder / VLB-Portal-Felder | ja (Consignment) | ja | nein |
| `documentData` | **nur am Order** | (variiert) | je nach Config |
| Kennzeichen / Grenze / Zeitpunkt | **nicht im Schema** | ja (Custom) | nein |

**Automate-Job muss auf PortalVLB v4 zeigen.**

## Order-Suche

Lookup-Felder am Order (`IsLookupMember=true`):

| Prio | Feld | JSON |
|------|------|------|
| 1 | ExternalNumber | `order.externalNumber` |
| 2 | Number | `order.number` |
| 3 | OrderReference1 | `order.orderReference1` |
| 4–5 | OrderReference2/3 | … |

In Automate: Order-Identifikation → bei nicht gefunden **anlegen**.

## Portal-Flags

- PortalVLB-Job: `SOLOPLAN_INCLUDE_PORTAL_FLAGS=true` (Default) → `erstelltviaVLBPortal`, `verzollungsauftrag`, `exportVLBPORTAL`
- nur v3-Job: `SOLOPLAN_INCLUDE_PORTAL_FLAGS=false`

## Create = Auftrag, nicht Sendung

Portal schreibt nur `order[]` (`SOLOPLAN_FILE_FORMAT=order`).  
`actionAttribute: Create` steht **nur am Order**. Consignments sind Nested am Auftrag
(kein Top-Level-`consignment`, kein Create an der Sendung).

## Schema-Fallen (v4)

- Keine `null` bei String-Feldern (`mailSmartborder`, `zAZVLBPortal`, …) — Feld weglassen.
- Kein leeres `documentData: []` — weglassen oder mit Inhalt.
- Kein `documentData` an `consignments[]`.
- Keine Felder `kennzeichen`, `kennzeichenAnhänger`, `grenzübergang`, `zeitpunktanderGrenze`.

## Mapper

`apps/api/src/integrations/soloplan-order.mapper.ts`

## Erweiterte OrderImport-v3-Config (Portal-Felder)

Historisch: `/opt/cursor/artifacts/SoloplanOrderImport_v3_plus_PORTAL_fields.xml`  
Name in CarLo: `SoloplanOrderImport_PORTALfields`  
Für Sperger bevorzugt **PortalVLB v4** statt dieser Merge-Variante.
