# Keycloak Quickstart (Docker Compose)

This repository includes an optional Keycloak container to make SSO login easy for anyone running `docker compose up`.

## What this gives you

- A Keycloak server published at http://localhost:8080
- A pre-imported realm: `socoles`
- A pre-created OIDC client: `socoles-frontend` (confidential)
- Valid redirect URIs (local):
  - http://localhost:3000/api/auth/callback/*
  - http://127.0.0.1:3000/api/auth/callback/*
- Post logout redirect URIs: `http://localhost:3000/`, `http://localhost:3000`, `http://127.0.0.1:3000/`, `http://127.0.0.1:3000`

No `/etc/hosts` entry is required. The browser uses `localhost:8080`; the frontend container uses `keycloak:8080` on the Docker network.

## Environment variables

In `.env` (copied from `.env.example`), set:

```
NEXTAUTH_URL=http://localhost:3000
NEXTAUTH_SECRET=<a-long-random-string>
KEYCLOAK_ISSUER=http://keycloak:8080/realms/socoles
KEYCLOAK_ISSUER_PUBLIC=http://localhost:8080/realms/socoles
KEYCLOAK_CLIENT_ID=socoles-frontend
KEYCLOAK_CLIENT_SECRET=change-me
KEYCLOAK_LOGOUT_REDIRECT_URI=http://localhost:3000/
```

You can change the Keycloak admin credentials by setting `KEYCLOAK_ADMIN` and `KEYCLOAK_ADMIN_PASSWORD` in `.env`.

## Start services

```
docker compose up -d
```

Open the admin console at http://localhost:8080/ and login with the admin credentials. You’ll see the `socoles` realm and `socoles-frontend` client imported.

Public self-registration is off. Students do not get Keycloak accounts. Create the instructor in the admin console (Users → Add user) or set `KEYCLOAK_INSTRUCTOR_USERNAME` and `KEYCLOAK_INSTRUCTOR_PASSWORD` before `docker compose up`. The `keycloak-bootstrap` service applies the logout URIs, the display name `Программа для тестирования SQLAM`, the Russian login theme, and `registrationAllowed=false` to an existing realm without deleting the Keycloak volume. The username field on the login, password-reset, and password-update screens is «Имя входа».

## Russian login screens

`realm-export/socoles-realm.json` enables Keycloak internationalization for new imports:

- `internationalizationEnabled`: `true`
- `supportedLocales`: `ru`, `en`
- `defaultLocale`: `ru`

The built-in Keycloak login theme already contains Russian strings, so no custom theme is shipped. English remains available from the language switcher on the login page.

This export is applied only when Keycloak’s database is initialized. An existing realm is not updated by pulling this file. To turn Russian on for a realm that is already running, open the admin console → Realm settings → Localization, enable internationalization, add `ru` and `en`, and set the default locale to `ru`. Recreating the Keycloak volume also picks up the export, and it deletes realm users. Client secrets and admin passwords are unchanged.

Keycloak account text follows the realm locale. Student invite links are printed from the app. The academy install does not send them.

## Production notes

- Replace `http://localhost:3000` with your public origin (e.g., `https://socoles.cs.ru.nl`) in NEXTAUTH_URL and KEYCLOAK_LOGOUT_REDIRECT_URI.
- Update the client’s Valid Redirect URIs and Post Logout Redirect URIs to match your domain.
- Rotate `NEXTAUTH_SECRET` to a long, random value and keep it stable.
- Change the Keycloak client secret and admin credentials.
