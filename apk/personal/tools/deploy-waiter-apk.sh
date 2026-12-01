#!/usr/bin/env bash
# Publishes release/<ver>/possistem-waiter-<ver>.apk + release/latest.json to possistem.az over the `pos` SSH alias.
# Adds the nginx blocks for /downloads/android/waiter/ once (backup first, nginx -t before reload).
# The APK goes up before latest.json; nothing on the server is deleted. No public page links to it:
# the till's Parametrlər → Ofisiant telefonları reads latest.json.
set -euo pipefail
cd "$(dirname "$0")/.."
VER=$(node -p "require('./release/latest.json').versionName"); SHA=$(node -p "require('./release/latest.json').sha256")
APK=release/$VER/possistem-waiter-$VER.apk; test -f "$APK"
STAMP=$(date -u +%Y%m%dT%H%M%SZ); DIR=/var/www/possistem-downloads/android/waiter
ssh pos "mkdir -p $DIR/$VER && cp /etc/nginx/sites-enabled/possistem /etc/nginx/possistem.before-waiter-$STAMP"
for i in 1 2 3 4 5; do rsync -a --partial "$APK" pos:$DIR/$VER/ && break; sleep 5; done
ssh pos "sha256sum $DIR/$VER/possistem-waiter-$VER.apk | grep -q $SHA"
ssh pos 'python3 - <<"PY"
p="/etc/nginx/sites-enabled/possistem"; s=open(p).read()
if "/downloads/android/waiter/" not in s:
    a=s.index("    # Signed Android support-desk APKs")
    block=s[a:s.index("access_log off;\n    }\n", a)+len("access_log off;\n    }\n")]
    w=block.replace("support-desk APKs (public page: possistem.az/destek/app); publish the APK before this feed.","waiter APKs (linked only from the till: Parametrlər → Ofisiant telefonları); publish the APK before this feed.").replace("/support/","/waiter/")
    s=s.replace(block, block+"\n"+w); open(p,"w").write(s); print("nginx: waiter blocks added")
PY
nginx -t && systemctl reload nginx'
scp release/latest.json pos:$DIR/latest.json.new
ssh pos "mv $DIR/latest.json.new $DIR/latest.json"
curl -fsS https://possistem.az/downloads/android/waiter/latest.json | grep -q "$SHA"
curl -fsS https://possistem.az/downloads/android/waiter/$VER/possistem-waiter-$VER.apk | sha256sum | grep -q "$SHA"
echo "waiter $VER live: https://possistem.az/downloads/android/waiter/$VER/possistem-waiter-$VER.apk"
