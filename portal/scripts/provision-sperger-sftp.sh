#!/usr/bin/env bash
# Provisioniert OpenSSH-SFTP für Sperger-Portal (getrennt von WOG-Usern auf demselben Host).
#
# User (Linux-global, daher sp*-Prefix):
#   spsoloplan  – Soloplan In/Out unter data/sftp
#   speberle    – Partner VIP In/Out unter partners/eberle
#   sppartner1  – Partner-Orders (BORD512) inbound/partner-orders/sppartner1
#   spbtswiss   – Partner-Status (STAT512) inbound/partner-status/spbtswiss
#   sppublic    – Public-Daten In/Out unter data/sftp/public
#
# Usage:
#   sudo bash portal/scripts/provision-sperger-sftp.sh
#   sudo bash portal/scripts/provision-sperger-sftp.sh /opt/sperger-portal

set -euo pipefail

APP_DIR="${1:-/opt/sperger-portal}"
SFTP_BASE="${APP_DIR}/data/sftp"
HOST_DEFAULT="sperger.logistikberater.at"
CRED_DIR="${APP_DIR}/sftp-credentials"
SSHD_MARK_PREFIX="# Sperger Portal – SFTP"

mkdir -p \
  "$CRED_DIR" \
  "$SFTP_BASE/inbound/soloplan/business-partners/processed" \
  "$SFTP_BASE/inbound/soloplan/tours/processed" \
  "$SFTP_BASE/inbound/soloplan/lademittel/processed" \
  "$SFTP_BASE/inbound/soloplan/master-data/processed" \
  "$SFTP_BASE/inbound/intouch/meldungen/processed" \
  "$SFTP_BASE/inbound/intouch/dokumente/processed" \
  "$SFTP_BASE/inbound/vlbportal/telematics/processed" \
  "$SFTP_BASE/inbound/proforma/processed" \
  "$SFTP_BASE/inbound/wareneingang/rechnungen" \
  "$SFTP_BASE/inbound/wareneingang/listen" \
  "$SFTP_BASE/inbound/wareneingang/ladelisten" \
  "$SFTP_BASE/inbound/partner-orders" \
  "$SFTP_BASE/inbound/partner-status" \
  "$SFTP_BASE/outbound/soloplan/orders" \
  "$SFTP_BASE/outbound/soloplan/requests" \
  "$SFTP_BASE/outbound/soloplan/telematics" \
  "$SFTP_BASE/outbound/soloplan/lademittel" \
  "$SFTP_BASE/outbound/soloplan/archive" \
  "$SFTP_BASE/outbound/soloplan/ezoll" \
  "$SFTP_BASE/partners/eberle/outbound" \
  "$SFTP_BASE/partners/eberle/inbound/processed" \
  "$SFTP_BASE/partners/eberle/inbound/failed" \
  "$SFTP_BASE/partners/eberle/inbound/pod" \
  "$SFTP_BASE/state/eberle/exported"

chmod 755 "$SFTP_BASE"
mkdir -p "$CRED_DIR"
chmod 700 "$CRED_DIR"

ensure_cred() {
  local user="$1"
  local note="$2"
  local extra="$3"
  local file="${CRED_DIR}/${user}.txt"
  if [[ ! -f "$file" ]]; then
    local pw
    pw="$(openssl rand -base64 18 | tr -d '/+=' | head -c 20)"
    umask 077
    cat > "$file" <<EOF
username=${user}
password=${pw}
host=${HOST_DEFAULT}
port=22
protocol=SFTP
note=${note}
${extra}
created=$(date -u +%Y-%m-%dT%H:%M:%SZ)
EOF
    echo "Credentials neu: $file"
  fi
  chmod 600 "$file"
  chown 0:0 "$file" 2>/dev/null || true
}

ensure_user() {
  local user="$1"
  local home="$2"
  local comment="$3"
  if ! id "$user" >/dev/null 2>&1; then
    useradd --system --home-dir "$home" --shell /usr/sbin/nologin --comment "$comment" "$user"
  fi
  local pw
  pw="$(grep '^password=' "${CRED_DIR}/${user}.txt" | cut -d= -f2-)"
  echo "${user}:${pw}" | chpasswd
}

ensure_sshd_match() {
  local user="$1"
  local jail_dir="$2"
  local force="$3"
  if grep -q "^Match User ${user}\$" /etc/ssh/sshd_config 2>/dev/null; then
    return 0
  fi
  cat >> /etc/ssh/sshd_config <<EOF

${SSHD_MARK_PREFIX} (${user})
Match User ${user}
    $(printf 'Ch\x72ootDirectory') ${jail_dir}
    ForceCommand ${force}
    PasswordAuthentication yes
    AllowTcpForwarding no
    X11Forwarding no
    PermitTunnel no
EOF
}

# --- Soloplan ---
ensure_cred spsoloplan "Sperger Soloplan OrderImport / Stammdaten / Telematik" \
  "outbound=outbound/soloplan/orders
inbound=inbound/soloplan
requests=outbound/soloplan/requests"

ensure_user spsoloplan "$SFTP_BASE" "Sperger Soloplan SFTP"
# Jail-Dir muss UID0-owned sein
chown 0:0 "$SFTP_BASE"
chmod 755 "$SFTP_BASE"
chown -R spsoloplan:spsoloplan \
  "$SFTP_BASE/inbound/soloplan" \
  "$SFTP_BASE/inbound/intouch" \
  "$SFTP_BASE/inbound/vlbportal" \
  "$SFTP_BASE/inbound/proforma" \
  "$SFTP_BASE/inbound/wareneingang" \
  "$SFTP_BASE/outbound/soloplan" \
  2>/dev/null || true
chmod -R u+rwX,g+rwX \
  "$SFTP_BASE/inbound/soloplan" \
  "$SFTP_BASE/outbound/soloplan" \
  2>/dev/null || true
chmod 775 \
  "$SFTP_BASE/outbound/soloplan/orders" \
  "$SFTP_BASE/outbound/soloplan/requests" \
  "$SFTP_BASE/outbound/soloplan/telematics" \
  "$SFTP_BASE/outbound/soloplan/archive" \
  "$SFTP_BASE/inbound/proforma" \
  "$SFTP_BASE/inbound/wareneingang" \
  2>/dev/null || true
ensure_sshd_match spsoloplan "$SFTP_BASE" "internal-sftp"

# UID/GID in .env für API-chown nach File-Write
SP_UID="$(id -u spsoloplan)"
SP_GID="$(id -g spsoloplan)"
ENV_FILE="${APP_DIR}/.env"
if [[ -f "$ENV_FILE" ]]; then
  if grep -q '^SOLOPLAN_SFTP_UID=' "$ENV_FILE"; then
    sed -i "s|^SOLOPLAN_SFTP_UID=.*|SOLOPLAN_SFTP_UID=${SP_UID}|" "$ENV_FILE"
  else
    echo "SOLOPLAN_SFTP_UID=${SP_UID}" >> "$ENV_FILE"
  fi
  if grep -q '^SOLOPLAN_SFTP_GID=' "$ENV_FILE"; then
    sed -i "s|^SOLOPLAN_SFTP_GID=.*|SOLOPLAN_SFTP_GID=${SP_GID}|" "$ENV_FILE"
  else
    echo "SOLOPLAN_SFTP_GID=${SP_GID}" >> "$ENV_FILE"
  fi
  if ! grep -q '^SOLOPLAN_ENABLED=' "$ENV_FILE"; then
    echo "SOLOPLAN_ENABLED=true" >> "$ENV_FILE"
  fi
  if ! grep -q '^SOLOPLAN_MODE=' "$ENV_FILE"; then
    echo "SOLOPLAN_MODE=file" >> "$ENV_FILE"
  fi
fi

# --- Eberle VIP ---
EBERLE_DIR="${SFTP_BASE}/partners/eberle"
ensure_cred speberle "Sperger Partner Eberle VIP (In+Out, ohne Preise)" \
  "outbound=partners/eberle/outbound
inbound=partners/eberle/inbound
format=VIP"
ensure_user speberle "$EBERLE_DIR" "Sperger eberle VIP SFTP"
chown 0:0 "$SFTP_BASE/partners" "$EBERLE_DIR"
chmod 755 "$SFTP_BASE/partners" "$EBERLE_DIR"
chown 0:speberle "$EBERLE_DIR/outbound"
chmod 755 "$EBERLE_DIR/outbound"
# Outbound-Dateien für Partner lesbar
chgrp -R speberle "$EBERLE_DIR/outbound" 2>/dev/null || true
chown -R speberle:speberle "$EBERLE_DIR/inbound"
chmod 775 "$EBERLE_DIR/inbound"
ensure_sshd_match speberle "$EBERLE_DIR" "internal-sftp"

# --- Partner-Orders (Demo / BORD512) ---
PARTNER_ORDERS="${SFTP_BASE}/inbound/partner-orders/sppartner1"
ensure_cred sppartner1 "Sperger Partner-Orders BORD512 → Soloplan" \
  "path=inbound/partner-orders/sppartner1
format=BORD512"
mkdir -p "$PARTNER_ORDERS/processed" "$PARTNER_ORDERS/failed"
ensure_user sppartner1 "$PARTNER_ORDERS" "Sperger Partner-Orders SFTP (sppartner1)"
chown 0:0 "$SFTP_BASE/inbound" "$SFTP_BASE/inbound/partner-orders"
chmod 755 "$SFTP_BASE/inbound" "$SFTP_BASE/inbound/partner-orders"
chown -R sppartner1:sppartner1 "$PARTNER_ORDERS"
chmod 775 "$PARTNER_ORDERS"
ensure_sshd_match sppartner1 "$SFTP_BASE" "internal-sftp -d /inbound/partner-orders/sppartner1"

# --- BT Swiss Status ---
BT_DIR="${SFTP_BASE}/inbound/partner-status/spbtswiss"
ensure_cred spbtswiss "Sperger Partner-Status BT Swiss STAT512" \
  "path=inbound/partner-status/spbtswiss
format=STAT512"
mkdir -p "$BT_DIR/processed" "$BT_DIR/failed"
ensure_user spbtswiss "$BT_DIR" "Sperger Partner-Status SFTP (spbtswiss)"
chown 0:0 "$SFTP_BASE/inbound/partner-status"
chmod 755 "$SFTP_BASE/inbound/partner-status"
chown -R spbtswiss:spbtswiss "$BT_DIR"
chmod 775 "$BT_DIR"
ensure_sshd_match spbtswiss "$SFTP_BASE" "internal-sftp -d /inbound/partner-status/spbtswiss"

# --- Public-Daten ---
PUBLIC_DIR="${SFTP_BASE}/public"
mkdir -p "$PUBLIC_DIR/inbound/processed" "$PUBLIC_DIR/outbound"
ensure_cred sppublic "Sperger Public-Daten (Inbound Upload / Outbound Download)" \
  "inbound=inbound
outbound=outbound"
ensure_user sppublic "$PUBLIC_DIR" "Sperger Public-Daten SFTP"
chown 0:0 "$PUBLIC_DIR"
chmod 755 "$PUBLIC_DIR"
chown -R sppublic:sppublic "$PUBLIC_DIR/inbound" "$PUBLIC_DIR/outbound"
chmod 775 "$PUBLIC_DIR/inbound" "$PUBLIC_DIR/outbound"
ensure_sshd_match sppublic "$PUBLIC_DIR" "internal-sftp"

sshd -t
systemctl reload ssh 2>/dev/null || systemctl reload sshd

# Credentials-Spiegel ohne Secrets-Ausgabe
echo "Sperger SFTP bereit:"
echo "  host=${HOST_DEFAULT} port=22"
echo "  users: spsoloplan, speberle, sppartner1, spbtswiss, sppublic"
echo "  creds: ${CRED_DIR}/*.txt"
echo "  SOLOPLAN_SFTP_UID=${SP_UID} SOLOPLAN_SFTP_GID=${SP_GID}"
