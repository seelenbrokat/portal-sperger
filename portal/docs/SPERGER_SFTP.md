# Sperger SFTP (Soloplan & Partner)

OpenSSH internal-sftp auf **Port 22**, Host `sperger.logistikberater.at`.

Auf demselben VPS existieren bereits WOG-User (`soloplan`, `eberle`, …) – Sperger nutzt daher eigene User mit Prefix `sp`.

| User | Zweck | Nach Login |
|------|--------|------------|
| `spsoloplan` | Soloplan OrderImport / Stammdaten / Telematik | `outbound/soloplan/…`, `inbound/soloplan/…` |
| `speberle` | Eberle VIP In+Out | `/outbound`, `/inbound` |
| `sppartner1` | Partner-Orders (BORD512) | Drop-Verzeichnis |
| `spbtswiss` | Partner-Status (STAT512) | Drop-Verzeichnis |

Credentials: `/opt/sperger-portal/sftp-credentials/*.txt` (**nicht in Git**, ausserhalb des SFTP-Jail).

Provisioning:

```bash
sudo bash portal/scripts/provision-sperger-sftp.sh /opt/sperger-portal
```
