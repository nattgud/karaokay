#!/bin/sh
# Installerar, uppdaterar, flyttar eller avinstallerar en egen Karaokay-server på Linux. Samma rad gör allt:
#   curl -fsSL https://raw.githubusercontent.com/nattgud/karaokay/main/install.sh | sh
set -eu
REPO=${KARAOKAY_REPO:-https://github.com/nattgud/karaokay}
TTY=${KARAOKAY_TTY:-/dev/tty}
MEMO=${KARAOKAY_MEMO:-$HOME/.karaokay-mapp} # minns var servern ligger
say() { printf '\n\033[1;33m%s\033[0m\n' "$1"; }
die() { printf '\n\033[1;31m%s\033[0m\n' "$1" >&2; exit 1; }
ask() { printf '%s ' "$1" >&2; IFS= read -r A <&3 || A=; printf '%s' "$A"; }
val() { sed -n "s/^$1=//p" "$DIR/.env"; }
busy() { [ -d "$1" ] && [ -n "$(ls -A "$1")" ]; }
# Frågar efter en mapp. Är den upptagen av något annat används en egen undermapp.
folder() {
  while :; do
    F=$(ask "$1 (Enter = $2):"); [ -n "$F" ] || F=$2; case $F in "~") F=$HOME;; "~/"*) F=$HOME/${F#??};; esac; F=$(printf '%s' "$F" | sed 's#//*#/#g; s#/$##')
    case $F in *[:\"\$\'\\\#]*|*/../*|*/..) echo 'Välj en mapp utan specialtecken.' >&2; continue;; /?*) ;; *) echo 'Skriv hela sökvägen, till exempel /srv/karaokay.' >&2; continue;; esac
    if busy "$F" && [ ! -e "$F/$3" ]; then F="$F/$4"; echo "Mappen används till annat, så det blir $F" >&2; if busy "$F" && [ ! -e "$F/$3" ]; then echo 'Den är också upptagen. Välj en annan.' >&2; continue; fi; fi
    printf '%s' "$F"; return
  done
}
[ -r "$TTY" ] || die 'Kör skriptet i en terminal, det behöver ställa några frågor.'
exec 3<"$TTY"

# Finns servern redan?
DIR=${KARAOKAY_DIR:-}; [ -n "$DIR" ] || { [ ! -f "$MEMO" ] || DIR=$(cat "$MEMO"); }; [ -n "$DIR" ] || { [ ! -f "$HOME/karaokay/.env" ] || DIR=$HOME/karaokay; }
WHAT=ny
if [ -n "$DIR" ] && [ -f "$DIR/.env" ]; then
  say "Karaokay finns i $DIR"
  case $(ask 'Enter = uppdatera, F = flytta låtbiblioteket, A = avinstallera:') in f*|F*) WHAT=flytta;; a*|A*) WHAT=avinstallera;; *) WHAT=uppdatera;; esac
else DIR=${KARAOKAY_DIR:-}; fi

if ! command -v docker >/dev/null 2>&1; then
  case $(ask 'Docker saknas. Installera det med Dockers eget skript (get.docker.com)? [J/n]') in n*|N*) die 'Installera Docker och kör skriptet igen.';; esac
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh; if [ "$(id -u)" = 0 ]; then sh /tmp/get-docker.sh; else sudo sh /tmp/get-docker.sh; fi; rm -f /tmp/get-docker.sh
fi
D=docker; docker info >/dev/null 2>&1 || D='sudo docker'
$D compose version >/dev/null 2>&1 || die 'Docker Compose saknas. Installera paketet docker-compose-plugin och kör skriptet igen.'
root() { $D compose run --rm --no-deps -T -u root --entrypoint sh "$@" </dev/null; } # rättigheter till låtarna, även utan sudo
WIPE='for d in "$P"/*/; do [ -f "$d/song.json" ] && rm -rf "$d"; done; rm -f "$P/.karaokay"; true'
up() { $D compose up -d --remove-orphans; i=0; until curl -fs "http://127.0.0.1:$(val PORT)/health" >/dev/null 2>&1; do i=$((i + 1)); [ $i -lt 45 ] || { $D compose logs --tail 30 karaokay; return 1; }; sleep 2; done; }

if [ $WHAT = avinstallera ]; then
  cd "$DIR"; S=$(val SONGS_DIR)
  case $(ask 'Ta bort Karaokay-servern? Topplistor och inställningar försvinner. [j/N]') in j*|J*) ;; *) echo 'Inget är ändrat.'; exit 0;; esac
  case $(ask "Behålla låtarna${S:+ i $S}? [J/n]") in n*|N*) KEEP=;; *) KEEP=1;; esac
  if [ -n "$KEEP" ] && [ -z "$S" ]; then S=$HOME/karaokay-latar; mkdir -p "$S"; root -v "$S:/ut" karaokay -c 'cp -a /data/songs/. /ut/ && touch /ut/.karaokay' || die 'Kunde inte kopiera ut låtarna. Inget är borttaget.'; fi
  [ -n "$KEEP" ] || [ -z "$S" ] || root karaokay -c "P=/songs; $WIPE"
  $D compose --profile https down -v --rmi local --remove-orphans
  rm -rf analyzer public server tools .gitattributes .gitignore .dockerignore .env .env.example Dockerfile README.md compose.yaml deploy.example.json deploy.ps1 install.ps1 install.sh package.json package-lock.json
  cd /; [ -n "$KEEP" ] || [ -z "$S" ] || rmdir "$S" 2>/dev/null || true; rmdir "$DIR" 2>/dev/null || true; [ "$(cat "$MEMO" 2>/dev/null)" != "$DIR" ] || rm -f "$MEMO"
  say 'Karaokay är avinstallerat'; [ -z "$KEEP" ] || echo "Låtarna finns kvar i $S. Välj den mappen om du installerar igen."; echo 'Docker finns kvar, eftersom annat kan använda det.'; exit 0
fi

if [ $WHAT = flytta ]; then
  cd "$DIR"; OLD=$(val SONGS_DIR); echo "Låtarna ligger nu i ${OLD:-Dockers egen lagring}."
  NEW=$(folder 'Vart ska låtbiblioteket flyttas?' "$DIR/latar" .karaokay karaokay-latar); [ "$NEW" != "$OLD" ] || die 'Låtarna ligger redan där.'; case $NEW/ in "${OLD:-/ingen}"/*) die 'Välj en mapp utanför den gamla.';; esac
  mkdir -p "$NEW" 2>/dev/null || sudo mkdir -p "$NEW"; $D compose stop karaokay
  say 'Kopierar låtarna'; if ! root -v "$NEW:/ny" karaokay -c 'S=${SONGS_DIR:-/data/songs}; cp -a "$S"/. /ny/ && touch /ny/.karaokay && chown node:node /ny'; then $D compose start karaokay; die 'Det gick inte att kopiera. Låtarna ligger kvar på den gamla platsen.'; fi
  cp -p .env .env.old; { grep -v '^SONGS_DIR=' .env.old; echo "SONGS_DIR=$NEW"; } > .env
  if ! up; then mv .env.old .env; up || true; die 'Servern startade inte med den nya mappen, så allt är som förut.'; fi; rm -f .env.old
  if [ -n "$OLD" ]; then root -v "$OLD:/gammal" karaokay -c "P=/gammal; $WIPE"; rmdir "$OLD" 2>/dev/null || true; else root karaokay -c "P=/data/songs; $WIPE"; fi
  say "Klart! Låtarna ligger nu i $NEW"; exit 0
fi

if [ $WHAT = ny ]; then
  say 'Var ska allt ligga?'; [ -n "$DIR" ] || DIR=$(folder 'Servern' "$HOME/karaokay" .env karaokay)
  SONGS=$(folder 'Låtbiblioteket, ungefär 35 MB per låt' "$DIR/latar" .karaokay karaokay-latar)
fi
say 'Hämtar Karaokay'
mkdir -p "$DIR" 2>/dev/null || { sudo mkdir -p "$DIR"; sudo chown "$(id -u):$(id -g)" "$DIR"; }; cd "$DIR"
if [ -z "${KARAOKAY_LOCAL:-}" ]; then curl -fsSL "$REPO/archive/refs/heads/main.tar.gz" -o .new.tar.gz || die "Kunde inte hämta $REPO"; tar -xzf .new.tar.gz --strip-components=1; rm .new.tar.gz; else tar -xf "$KARAOKAY_LOCAL"; fi

if [ $WHAT = ny ]; then
  say 'Några frågor till'
  while :; do DOMAIN=$(ask 'Vilken adress ska spelet ha? Den måste redan peka på servern, till exempel karaoke.example.com:' | sed 's#^https\{0,1\}://##; s#/.*##' | tr 'A-Z' 'a-z'); printf '%s' "$DOMAIN" | grep -Eq '^[a-z0-9.-]+\.[a-z]{2,}$' && break; echo 'Skriv en adress med punkt i, utan https.'; done
  PASS=$(ask 'Välj ett lösenord för den som startar rum (Enter = skapa ett åt mig):')
  while [ -n "$PASS" ] && ! printf '%s' "$PASS" | grep -Eq '^[A-Za-z0-9_.-]{8,60}$'; do PASS=$(ask 'Minst 8 tecken: bokstäver a-z, siffror, punkt, - och _. Försök igen:'); done
  rnd() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
  [ -n "$PASS" ] || PASS="sjung-$(rnd 4)"
  echo; echo 'Processorgruppen: servrar som hjälper varandra att göra i ordning nya låtar.'
  echo 'Din server får hjälp när dina egna datorer är av. Datorer du kopplar hjälper andra när de är lediga,'
  echo 'och hämtar då låtar från YouTube via ditt nät. Du kan ändra dig när som helst i adminpanelen.'
  case $(ask 'Vill du vara med? [j/N]') in j*|J*|y*|Y*) GROUP=1;; *) GROUP=0;; esac
  PROFILE=https; PORT=3200
  if (ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | grep -Eq '[:.](80|443) '; then PROFILE=; echo; echo 'Port 80 eller 443 används redan, så din egen webbserver får sköta https. Se README under "Egen webbserver".'; fi
  while (ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | grep -q ":$PORT "; do PORT=$((PORT + 1)); done
  (umask 077; printf 'DOMAIN=%s\nSITE_PASSWORD=%s\nWORKER_KEY=%s\nGROUP=%s\nPORT=%s\nCOMPOSE_PROFILES=%s\nSONGS_DIR=%s\n' "$DOMAIN" "$PASS" "$(rnd 24)" "$GROUP" "$PORT" "$PROFILE" "$SONGS" > .env)
  [ -n "${KARAOKAY_DIR:-}" ] || printf '%s' "$DIR" > "$MEMO"
fi

say 'Bygger och startar (första gången tar några minuter)'
$D compose build karaokay
S=$(val SONGS_DIR); if [ -n "$S" ] && [ ! -e "$S/.karaokay" ]; then mkdir -p "$S" 2>/dev/null || sudo mkdir -p "$S"; root karaokay -c 'touch /songs/.karaokay && chown node:node /songs'; fi
up || die 'Servern startade inte. Se felet ovan.'

say 'Klart!'
echo "Adress:    https://$(val DOMAIN)"
[ $WHAT != ny ] || echo "Lösenord:  $(val SITE_PASSWORD)"
[ -n "$(val COMPOSE_PROFILES)" ] || echo "Koppla din webbserver till http://127.0.0.1:$(val PORT)"
[ $WHAT != ny ] || echo 'Nästa steg: logga in, starta ett rum och öppna Adminpanel, Datorer för att koppla en dator som gör nya låtar.'
echo 'Kör samma rad igen för att uppdatera, flytta låtbiblioteket eller avinstallera.'
