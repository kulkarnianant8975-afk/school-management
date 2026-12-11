#!/usr/bin/env bash
# Deploys one school to the shared VPS (same pattern as FirstRole): source over SSH,
# image built on the server (x86_64), Caddy block added with a backup and a validate first.
#
#   deploy/deploy.sh <slug> <domain> <port>
#   deploy/deploy.sh sunrise school.pioneersdma.in 8795
#
# The domain needs a DNS A record to 187.127.190.28 first, or use an sslip host that
# needs no DNS:  sunrise-187-127-190-28.sslip.io
# Re-running updates the code and keeps the school's data and .env.
set -euo pipefail

SLUG=${1:?slug, e.g. sunrise}
DOMAIN=${2:?domain}
PORT=${3:-8795}
HOST=${VPS_HOST:-root@187.127.190.28}
KEY=${VPS_KEY:-$HOME/.ssh/devansh_vps}
DIR=/opt/school-$SLUG
CADDYFILE=/root/pdma-crm/Caddyfile
SSH=(ssh -i "$KEY" -o ConnectTimeout=20 "$HOST")

[[ $SLUG =~ ^[a-z0-9-]+$ ]] || { echo "slug: lowercase letters, digits, dashes"; exit 1; }
cd "$(dirname "$0")/.."

echo "→ Shipping source to $HOST:$DIR"
tar --exclude=node_modules --exclude=dist --exclude=data --exclude=.env --exclude=.git -czf - . \
  | "${SSH[@]}" "mkdir -p $DIR && tar -xzf - -C $DIR"

echo "→ Configuring, building and starting on the server"
"${SSH[@]}" bash -s -- "$SLUG" "$DOMAIN" "$PORT" "$DIR" "$CADDYFILE" <<'REMOTE'
set -euo pipefail
SLUG=$1 DOMAIN=$2 PORT=$3 DIR=$4 CADDYFILE=$5
cd "$DIR"

# One service, port and volume per school.
sed -i "s/^  school:/  school-$SLUG:/; s/8795/$PORT/g; s/school-data/school-$SLUG-data/g" compose.yaml

if [ ! -f .env ]; then
  PW=$(openssl rand -base64 12 | tr -d '/+=' | cut -c1-14)
  cat > .env <<ENV
BASE_URL=https://$DOMAIN
ADMIN_PASSWORD=$PW
WHATSAPP_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_MODE=template
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
ENV
  chmod 600 .env
  echo "NEW_ADMIN_PASSWORD=$PW"
else
  # Existing school: back up the database before the new code starts.
  VOL=$(docker volume ls -q | grep "school-$SLUG-data$" || true)
  if [ -n "$VOL" ]; then
    docker run --rm -v "$VOL":/data alpine sh -c "cp /data/school.sqlite /data/pre-deploy-$(date +%Y%m%d-%H%M%S).sqlite 2>/dev/null || true"
  fi
fi

docker compose -p "school-$SLUG" up -d --build

# Caddy: add the site once. Keep a backup, validate before reload, never restart.
CADDY=$(docker ps --filter publish=443 --format '{{.Names}}' | head -1)
# Where the host Caddyfile is mounted inside the Caddy container.
CONF=$(docker inspect "$CADDY" --format '{{range .Mounts}}{{if eq .Source "'"$CADDYFILE"'"}}{{.Destination}}{{end}}{{end}}')
[ -n "$CONF" ] || { echo "Could not find $CADDYFILE mounted in $CADDY; add the site by hand"; exit 1; }
if ! grep -q "^$DOMAIN {" "$CADDYFILE"; then
  cp "$CADDYFILE" "$CADDYFILE.bak-$(date +%Y%m%d-%H%M%S)"
  printf '\n%s {\n\tencode gzip\n\treverse_proxy school-%s:%s\n}\n' "$DOMAIN" "$SLUG" "$PORT" >> "$CADDYFILE"
  if ! docker exec "$CADDY" caddy validate --config "$CONF" --adapter caddyfile >/dev/null; then
    echo "Caddy config invalid: restoring backup"; cp "$(ls -t $CADDYFILE.bak-* | head -1)" "$CADDYFILE"; exit 1
  fi
  docker exec "$CADDY" caddy reload --config "$CONF" --adapter caddyfile
fi

sleep 5
docker exec "school-$SLUG-school-$SLUG-1" node -e "fetch('http://127.0.0.1:$PORT/healthz').then(r=>{console.log('health',r.status);process.exit(r.ok?0:1)})"
REMOTE

echo "✓ Deployed: https://$DOMAIN  (staff panel: /admin, username: admin)"
