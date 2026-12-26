#!/bin/sh
# Installerar eller uppdaterar en egen Karaokay-server på Linux:
#   curl -fsSL https://raw.githubusercontent.com/nattgud/karaokay/main/install.sh | sh
set -eu
REPO=${KARAOKAY_REPO:-https://github.com/nattgud/karaokay}
DIR=${KARAOKAY_DIR:-$HOME/karaokay}
TTY=${KARAOKAY_TTY:-/dev/tty}
say() { printf '\n\033[1;33m%s\033[0m\n' "$1"; }
die() { printf '\n\033[1;31m%s\033[0m\n' "$1" >&2; exit 1; }
ask() { printf '%s ' "$1" >&2; IFS= read -r A <&3 || A=; printf '%s' "$A"; }
[ -r "$TTY" ] || die 'Kör skriptet i en terminal, det behöver ställa några frågor.'
exec 3<"$TTY"

if ! command -v docker >/dev/null 2>&1; then
  case $(ask 'Docker saknas. Installera det med Dockers eget skript (get.docker.com)? [J/n]') in n*|N*) die 'Installera Docker och kör skriptet igen.';; esac
  curl -fsSL https://get.docker.com -o /tmp/get-docker.sh; if [ "$(id -u)" = 0 ]; then sh /tmp/get-docker.sh; else sudo sh /tmp/get-docker.sh; fi; rm -f /tmp/get-docker.sh
fi
D=docker; docker info >/dev/null 2>&1 || D='sudo docker'
$D compose version >/dev/null 2>&1 || die 'Docker Compose saknas. Installera paketet docker-compose-plugin och kör skriptet igen.'

say 'Hämtar Karaokay'
mkdir -p "$DIR"; cd "$DIR"
if [ -z "${KARAOKAY_LOCAL:-}" ]; then curl -fsSL "$REPO/archive/refs/heads/main.tar.gz" -o .new.tar.gz || die "Kunde inte hämta $REPO"; tar -xzf .new.tar.gz --strip-components=1; rm .new.tar.gz; fi

if [ ! -f .env ]; then
  say 'Några frågor'
  while :; do DOMAIN=$(ask 'Vilken adress ska spelet ha? Den måste redan peka på servern, till exempel karaoke.example.com:' | sed 's#^https\{0,1\}://##; s#/.*##' | tr 'A-Z' 'a-z'); printf '%s' "$DOMAIN" | grep -Eq '^[a-z0-9.-]+\.[a-z]{2,}$' && break; echo 'Skriv en adress med punkt i, utan https.'; done
  PASS=$(ask 'Välj ett lösenord för den som startar rum (Enter = skapa ett åt mig):')
  while [ -n "$PASS" ] && ! printf '%s' "$PASS" | grep -Eq '^[A-Za-z0-9_.-]{6,60}$'; do PASS=$(ask 'Minst 6 tecken: bokstäver a-z, siffror, punkt, - och _. Försök igen:'); done
  rnd() { od -An -N"$1" -tx1 /dev/urandom | tr -d ' \n'; }
  [ -n "$PASS" ] || PASS="sjung-$(rnd 4)"
  echo; echo 'Processorgruppen: servrar som hjälper varandra att göra i ordning nya låtar.'
  echo 'Din server får hjälp när dina egna datorer är av. Datorer du kopplar hjälper andra när de är lediga,'
  echo 'och hämtar då låtar från YouTube via ditt nät. Du kan ändra dig när som helst i spelet.'
  case $(ask 'Vill du vara med? [j/N]') in j*|J*|y*|Y*) GROUP=1;; *) GROUP=0;; esac
  PROFILE=https; PORT=3200
  if (ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | grep -Eq '[:.](80|443) '; then PROFILE=; echo; echo 'Port 80 eller 443 används redan, så din egen webbserver får sköta https. Se README under "Egen webbserver".'; fi
  while (ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | grep -q ":$PORT "; do PORT=$((PORT + 1)); done
  (umask 077; printf 'DOMAIN=%s\nSITE_PASSWORD=%s\nWORKER_KEY=%s\nGROUP=%s\nPORT=%s\nCOMPOSE_PROFILES=%s\n' "$DOMAIN" "$PASS" "$(rnd 24)" "$GROUP" "$PORT" "$PROFILE" > .env)
fi
val() { sed -n "s/^$1=//p" .env; }

say 'Bygger och startar (första gången tar några minuter)'
$D compose up -d --build --remove-orphans
i=0; until curl -fs "http://127.0.0.1:$(val PORT)/health" >/dev/null 2>&1; do i=$((i + 1)); [ $i -lt 45 ] || { $D compose logs --tail 30; die 'Servern startade inte. Se felet ovan.'; }; sleep 2; done

say 'Klart!'
echo "Adress:    https://$(val DOMAIN)"
echo "Lösenord:  $(val SITE_PASSWORD)"
[ -n "$(val COMPOSE_PROFILES)" ] || echo "Koppla din webbserver till http://127.0.0.1:$(val PORT)"
echo 'Nästa steg: logga in, starta ett rum och välj Analysdatorer för att koppla en dator som gör nya låtar.'
echo 'Uppdatera senare genom att köra samma rad igen.'
