#!/bin/bash
# Apply realm/client settings on an existing Keycloak database.
# Does not reimport the realm and does not delete users or volumes.
set -euo pipefail

URL="${KEYCLOAK_URL:-http://keycloak:8080}"
ADMIN="${KEYCLOAK_ADMIN:-admin}"
PASS="${KEYCLOAK_ADMIN_PASSWORD:-admin}"
KCADM=/opt/keycloak/bin/kcadm.sh

echo "Waiting for Keycloak admin API..."
ready=0
for _ in $(seq 1 40); do
  if "$KCADM" config credentials --server "$URL" --realm master --user "$ADMIN" --password "$PASS" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 3
done
if [ "$ready" -ne 1 ]; then
  echo "Keycloak admin login failed. Apply the settings from docs/perenos-i-ustanovka.md by hand." >&2
  exit 1
fi

"$KCADM" update realms/socoles \
  -s registrationAllowed=false \
  -s internationalizationEnabled=true \
  -s 'supportedLocales=["ru"]' \
  -s defaultLocale=ru \
  -s loginTheme=sqlam \
  -s accountTheme=sqlam \
  -s emailTheme=sqlam \
  -s displayName="Программа для тестирования SQLAM" \
  -s displayNameHtml="Программа для тестирования SQLAM"

# Realm texts override every theme for the Russian locale, including a page
# that still uses the built-in bundle. This does not reimport the realm.
loc_args=()
while IFS= read -r line || [ -n "$line" ]; do
  line=${line%$'\r'}
  case "$line" in
    ''|\#*) continue ;;
  esac
  loc_args+=(-s "$line")
done < /messages_ru.properties
# POST merges texts. Repeating it does not remove other realm texts or users.
"$KCADM" create realms/socoles/localization/ru "${loc_args[@]}"

CID=$("$KCADM" get clients -r socoles -q clientId=socoles-frontend --fields id --format csv --noquotes | grep -E '^[0-9a-fA-F-]{36}$' | head -n 1)
if [ -z "$CID" ]; then
  echo "Client socoles-frontend was not found." >&2
  exit 1
fi

"$KCADM" update "clients/$CID" -r socoles \
  -s "name=Программа для тестирования SQLAM" \
  -s 'redirectUris=["http://localhost:3000/api/auth/callback/*","http://127.0.0.1:3000/api/auth/callback/*"]' \
  -s 'webOrigins=["http://localhost:3000","http://127.0.0.1:3000"]' \
  -s 'attributes."post.logout.redirect.uris"="http://localhost:3000/##http://localhost:3000##http://127.0.0.1:3000/##http://127.0.0.1:3000"'

if [ -n "${KEYCLOAK_INSTRUCTOR_USERNAME:-}" ] && [ -n "${KEYCLOAK_INSTRUCTOR_PASSWORD:-}" ]; then
  EXISTING=$("$KCADM" get users -r socoles -q username="$KEYCLOAK_INSTRUCTOR_USERNAME" --fields id --format csv --noquotes | grep -E '^[0-9a-fA-F-]{36}$' || true)
  if [ -z "$EXISTING" ]; then
    "$KCADM" create users -r socoles \
      -s username="$KEYCLOAK_INSTRUCTOR_USERNAME" \
      -s email="${KEYCLOAK_INSTRUCTOR_EMAIL:-$KEYCLOAK_INSTRUCTOR_USERNAME}" \
      -s enabled=true \
      -s emailVerified=true >/dev/null
    "$KCADM" set-password -r socoles --username "$KEYCLOAK_INSTRUCTOR_USERNAME" --new-password "$KEYCLOAK_INSTRUCTOR_PASSWORD"
    echo "Instructor user created in Keycloak."
  else
    echo "Instructor user already exists; password was not changed."
  fi
fi

echo "registration off, login language ru, login field Имя входа, logout redirects registered, display name: Программа для тестирования SQLAM"
