# Soloplan Order-Import (CarLo)

API-Konfigurationen (lokal hochgeladen, nicht im Repo wegen Scanner/`IsR`…-Feldern):

- `SoloplanOrderImportPORTAL_v6_….xml` — **dieses Interface nutzen**
- `SoloplanOrderImport_v3_….xml` — Standard-Import, **nicht** fuer Portal-Creates

## Welches Interface?

| | **PORTAL v6** | **OrderImport v3** |
|--|---------------|---------------------|
| Name | `SoloplanOrderImportPORTAL` | `SoloplanOrderImport` |
| Order | Read Create Update | Read Create Update |
| Consignment | Read Create Update (als Hauptobjekt) | **nur Read** |
| `erstelltviaVLBPortal` / `verzollungsauftrag` | ja (CFBOOLEAN9 / CFBOOLEAN8) | **nein** → `NoAdditionalPropertiesAllowed` |
| SmartBorder-Felder | ja | nein |
| Schema-Validierung | `SkipSchemaValidation=true` | strenger |

**Automate-Job muss auf PORTAL v6 zeigen.**  
Fehler 19.12. 20:08 (`NoAdditionalPropertiesAllowed: erstelltviaVLBPortal`) = Job lief gegen **v3**.

## Order-Suche (beide Interfaces gleich)

Lookup-Felder am Order (`IsLookupMember=true`):

| Prio | Feld | JSON |
|------|------|------|
| 1 | ExternalNumber | `order.externalNumber` |
| 2 | Number | `order.number` |
| 3 | OrderReference1 | `order.orderReference1` |
| 4–5 | OrderReference2/3 | … |

`MissingValueBehavior=Ignore` → fehlende Felder werden nicht gesucht.  
Gesendete Werte werden gesucht; Abbruch bei „nicht gefunden“ steuert der **Automate-Job**.

In Automate: Order-Identifikation → bei nicht gefunden **anlegen**.

## Portal-Flags

- PORTAL-Job: `SOLOPLAN_INCLUDE_PORTAL_FLAGS=true` (Default)
- nur v3-Job: `SOLOPLAN_INCLUDE_PORTAL_FLAGS=false`

## Create = Auftrag, nicht Sendung

Portal schreibt nur `order[]` (`SOLOPLAN_FILE_FORMAT=order`).  
`actionAttribute: Create` steht **nur am Order**. Consignments sind Nested am Auftrag
(kein Top-Level-`consignment`, kein Create an der Sendung).

## Mapper

`apps/api/src/integrations/soloplan-order.mapper.ts`

## Erweiterte OrderImport-v3-Config (Portal-Felder)

Zusammengeführte Datei zum Import in CarLo:

`/opt/cursor/artifacts/SoloplanOrderImport_v3_plus_PORTAL_fields.xml`

Name in CarLo: `SoloplanOrderImport_PORTALfields` (v3.1-portalfields)

Ergänzt gegenüber v3:
- Order: `erstelltviaVLBPortal`, `verzollungsauftrag`
- Consignment: SmartBorder-/VLB-Felder (`MailSmartborder`, `SMSSmartBorder`, …)
- Consignment: Zugriff `Read Create Update`

Hinweis: Das behebt **nicht** den Create-Abbruch „Order Externe Nummer nicht gefunden“ —
dazu muss im Automate-Job bei Order-Suche „nicht gefunden → anlegen“ stehen.
