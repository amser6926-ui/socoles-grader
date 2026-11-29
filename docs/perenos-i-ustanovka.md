# SAQML test: обновление и перенос без GitHub

Интерфейс называется **SAQML test**. Каталог репозитория по-прежнему `socoles-grader`. Слоник на экране — официальный знак PostgreSQL. Он означает, что программа работает с PostgreSQL, а не что это сам PostgreSQL. «PostgreSQL» и слоник — товарные знаки PostgreSQL Community Association of Canada.

Не копируйте на флешку файл `.env`, тома Docker и выгрузки с настоящими студентами, если вы не переносите данные сознательно. В примерах только вымышленные номера вроде `ВЕ-543875`.

## 1. Обновить уже работающий Windows

Сначала запасная копия, без `docker compose down -v`.

В PowerShell, в каталоге программы (там, где лежат `docker-compose.yml` и `.env`):

```powershell
docker compose ps
docker compose exec -T db pg_dump -U socoles-web manageclass > backup-manageclass.sql
docker compose exec -T db pg_dump -U socoles-web grader > backup-grader.sql
docker compose exec -T db pg_dump -U socoles-web keycloak > backup-keycloak.sql
```

Три файла `.sql` уберите на флешку. Файл `.env` тоже скопируйте себе, но не кладите его в git.

Дальше подмените исходники этой веткой, **не трогая** `.env` и не удаляя тома. Пароли в `.env` оставьте как есть. Добавьте в `.env`, если этих строк ещё нет (значения пустые, пользователя преподавателя скрипт тогда не создаёт):

```text
KEYCLOAK_LOGOUT_REDIRECT_URI=http://localhost:3000/
KEYCLOAK_INSTRUCTOR_USERNAME=
KEYCLOAK_INSTRUCTOR_EMAIL=
KEYCLOAK_INSTRUCTOR_PASSWORD=
```

В браузере открывайте только `http://localhost:3000`, не `http://127.0.0.1:3000`.

Сборка и запуск без очистки томов:

```powershell
docker compose build
docker compose up -d
```

Сервис `keycloak-bootstrap` один раз правит уже существующий Keycloak и завершается. Он не переимпортирует realm и не стирает пользователей. Проверка:

```powershell
docker compose ps
docker compose logs keycloak-bootstrap
```

В логе должно быть: регистрация выключена, адреса выхода записаны, имя SAQML test.

Что именно он записывает в клиент `socoles-frontend` realm `socoles`:

- Valid redirect URIs: `http://localhost:3000/api/auth/callback/*` и `http://127.0.0.1:3000/api/auth/callback/*`
- Valid post logout redirect URIs: `http://localhost:3000/`, `http://localhost:3000`, `http://127.0.0.1:3000/`, `http://127.0.0.1:3000`
- Realm: Registration выключена, Display name = `SAQML test`

Если контейнер bootstrap не стартовал, то же самое можно выставить руками: `http://localhost:8080` → Administration Console → realm `socoles` → Realm settings (Localization уже можно не трогать) → Login → Registration OFF, Display name `SAQML test`. Затем Clients → `socoles-frontend` → те URI выше. Сохранить. Тома не удалять.

После обновления преподаватель входит по-прежнему через Keycloak (учётная запись с почтой, которая уже есть). Кнопки Register на странице Keycloak больше нет.

Старые студенты в базе не удаляются. У них мог быть вход по почте. Чтобы они вошли по новому правилу, в списке группы допишите фамилию, имя, отчество, личный номер и группу, затем выдайте новую ссылку для пароля. Старые работы ищутся и по старому ключу, и по личному номеру, поэтому оценки не затираются.

## 2. Флешка и компьютер без GitHub

На флешку положите каталог исходников **без** `.env`, без `.git` по желанию, без `node_modules` и без дампов студентов.

На компьютере, где интернет ещё есть, один раз соберите и сохраните образы. Имена берите из `docker compose images`, не из этого текста:

```powershell
docker compose build
docker compose images
docker save -o socoles-images.tar postgres:14 quay.io/keycloak/keycloak:24.0 <имена frontend и backend из списка>
```

На офлайн-компьютере:

```powershell
docker load -i socoles-images.tar
```

Если образы не везёте, на офлайн-машине нужен уже скачанный Docker и команда `docker compose build` из этих исходников. Без образов и без сети сборка не начнётся: базовые `node`, `postgres` и `keycloak` надо привезти в `docker save` заранее.

Рядом с `docker-compose.yml` создайте `.env` копированием `.env.example`. Пароли придумайте на месте, в этот файл-инструкцию их не вписывайте. Обязательно задайте свои значения для:

- `POSTGRES_PASSWORD`
- `GRADER_RUNNER_PASSWORD`
- `NEXTAUTH_SECRET`
- `KEYCLOAK_CLIENT_SECRET` (тот же секрет, что в клиенте Keycloak; для новой установки в realm-export стоит `change-me`, его лучше сменить и в Keycloak, и в `.env`)
- `INSTRUCTOR_SIGNUP_CODE`
- `NEXTAUTH_URL=http://localhost:3000`
- `KEYCLOAK_LOGOUT_REDIRECT_URI=http://localhost:3000/`

Саморегистрация студентов выключена. Преподавателя создайте одним из способов:

1. В `.env` на этой машине (не на флешке с чужими копиями) задайте `KEYCLOAK_INSTRUCTOR_USERNAME`, почту и `KEYCLOAK_INSTRUCTOR_PASSWORD`, затем `docker compose up -d`. Скрипт создаст пользователя, если его ещё нет, и пароль в лог не пишет.
2. Либо оставьте эти три строки пустыми, откройте `http://localhost:8080`, войдите в консоль администратора (`KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` из `.env`, по умолчанию их задаёт compose) и вручную добавьте одного пользователя realm `socoles` с включённой учётной записью. Форму Register студентам не включайте.

Потом откройте `http://localhost:3000`, войдите как преподаватель и введите `INSTRUCTOR_SIGNUP_CODE` из `.env`.

## 3. Студенты

Список — файл UTF-8, разделитель точка с запятой. Образец: `examples/students-example.txt`.

```text
Фамилия;Имя;Отчество;Личный номер;Группа
Иванов;Иван;Иванович;ВЕ-543875;ИС-21
```

В интерфейсе: Группа → «Загрузить список», затем «Ссылки для пароля». Получится такой же файл плюс столбец со ссылкой. Его печатают или раздают на первом занятии. Студент открывает ссылку, дважды вводит пароль и дальше входит личным номером и этим паролем.

В списке группы строки идут по группам. Можно изменить данные, удалить студента и выдать новую ссылку для пароля (почта для этого не нужна).

Число попыток задания: `1` — контрольная, несколько — практика, `0` или «Без ограничения» — сколько угодно. Сданная работа остаётся в истории, новая попытка её не затирает.

## 4. Чего не делать

- `docker compose down -v` удалит курсы, работы и пользователей Keycloak.
- Не кладите `.env`, дампы и файл со ссылками в git и не оставляйте их на чужой флешке.
- Не включайте обратно Registration в Keycloak: студенты заводятся только списком.
