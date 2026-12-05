# Программа для тестирования SQLAM: обновление на этом компьютере и флешка для академии

На экране программа называется **Программа для тестирования SQLAM** (коротко SQLAM). Папка на диске по-прежнему `C:\Users\Amser\socoles-grader`: это путь установки, его не переименовывают.

В примерах только вымышленные номера вроде `ВЕ-543875`.

Дальше два этапа. Сначала обновите и проверьте программу на уже работающем компьютере Windows. Только после проверки в браузере собирайте флешку для изолированной сети академии.

Команду `docker compose down -v` не выполняйте. Она удаляет курсы, работы и пользователей Keycloak.

Команды PowerShell вводите по одной: набрали строку, нажали Enter, дождались окончания, затем следующая строка. Рабочий каталог — папка, где лежат `docker-compose.yml` и `.env`. На этом компьютере это обычно `C:\Users\Amser\socoles-grader`.

В браузере открывайте только `http://localhost:3000`. Адрес `http://127.0.0.1:3000` для входа не используйте.

## Этап 1. Обновление уже работающей установки

Запустите Docker Desktop и подождите, пока он будет готов. Затем в PowerShell, по одной команде:

```powershell
cd C:\Users\Amser\socoles-grader
```

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\update-from-github.ps1
```

Тот же запуск двойным щелчком или из cmd: `scripts\update-from-github.cmd`.

Скрипт сам проверяет, что Docker запущен, кладёт три дампа и копию `.env` в `C:\Users\Amser\socoles-backups\<дата-время>` (содержимое `.env` на экран не выводит), забирает ветку `cursor/saqml-academy-product-8bf4` с GitHub и останавливается, если в папке есть незафиксированные изменения. Принудительный сброс он не делает. Затем выполняет `docker compose build`, `docker compose up -d` и в этом же окне показывает `docker compose logs keycloak-bootstrap`. Тома не удаляются. В конце напомните себе открыть только `http://localhost:3000`.

Успешный журнал bootstrap содержит: registration off, logout redirects registered, display name: Программа для тестирования SQLAM.

### Запасная копия вручную, если скрипт не используете

Запустите Docker Desktop и подождите, пока он будет готов.

Откройте PowerShell и перейдите в папку программы:

```powershell
cd C:\Users\Amser\socoles-grader
```

Снимите три дампа базы. Каждую команду запускайте отдельно:

```powershell
docker compose ps
```

```powershell
docker compose exec -T db pg_dump -U socoles-web manageclass > backup-manageclass.sql
```

```powershell
docker compose exec -T db pg_dump -U socoles-web grader > backup-grader.sql
```

```powershell
docker compose exec -T db pg_dump -U socoles-web keycloak > backup-keycloak.sql
```

```powershell
Get-ChildItem backup-*.sql
```

У каждого из трёх файлов столбец `Length` должен быть больше нуля. Если длина нулевая, дальше не идите: дамп не получился.

Личную копию этих трёх `.sql` и файла `.env` положите в отдельную папку, например `C:\Users\Amser\socoles-backups`. Эта личная копия в академию не едет.

```powershell
New-Item -ItemType Directory -Force -Path C:\Users\Amser\socoles-backups
```

```powershell
Copy-Item backup-manageclass.sql, backup-grader.sql, backup-keycloak.sql, .env -Destination C:\Users\Amser\socoles-backups
```

### Строки в `.env`

Пароли, которые уже записаны в `.env`, не меняйте. Если каких-то из этих строк нет, допишите только недостающие. Пустые имя и пароль означают, что скрипт нового преподавателя в Keycloak не создаёт:

```text
KEYCLOAK_LOGOUT_REDIRECT_URI=http://localhost:3000/
KEYCLOAK_INSTRUCTOR_USERNAME=
KEYCLOAK_INSTRUCTOR_EMAIL=
KEYCLOAK_INSTRUCTOR_PASSWORD=
```

Файл `.env` при смене исходников не удаляйте и не затирайте.

### Подмена исходников в уже существующем git-клоне

Эти две команды берут ветку `cursor/saqml-academy-product-8bf4` даже если `origin` указывает на другой адрес. Каждую запускайте отдельно:

```powershell
git fetch https://github.com/amser6926-ui/socoles-grader.git cursor/saqml-academy-product-8bf4
```

```powershell
git checkout -B cursor/saqml-academy-product-8bf4 FETCH_HEAD
```

Если `git checkout` сообщает о локальных изменениях, остановитесь. Принудительный сброс (`reset --hard` и похожие команды) не делайте.

### Сборка и запуск без удаления томов

Дождитесь конца каждой команды:

```powershell
docker compose build
```

```powershell
docker compose up -d
```

Эту команду запускайте в том же окне PowerShell, что и предыдущие:

```powershell
docker compose logs keycloak-bootstrap
```

Сервис `keycloak-bootstrap` один раз правит уже существующий Keycloak и завершается. Он не переимпортирует realm и не стирает пользователей. Успешный лог содержит: registration off, login language ru, logout redirects registered, display name: Программа для тестирования SQLAM. Форма входа преподавателя после этого на русском: «Вход в учетную запись», поле «Имя входа», «Пароль», «Забыли пароль?», кнопка «Вход». То же имя у поля на страницах смены и восстановления пароля. Если браузер помнит английский язык, обновите страницу.

Строка `ensure-client.sh: line 4: set: pipefail` значит, что сам bootstrap упал: у файла скрипта окончания строк Windows (CRLF), и Bash читает `pipefail` вместе с лишним символом возврата каретки. Это журнал контейнера в том же окне PowerShell. Другая оболочка здесь ни при чём.

Образы frontend и backend заново не собирайте. В том же PowerShell подтяните исправление и пересоздайте только bootstrap. Каждую команду — отдельно:

```powershell
git fetch https://github.com/amser6926-ui/socoles-grader.git cursor/saqml-academy-product-8bf4
```

```powershell
git checkout -B cursor/saqml-academy-product-8bf4 FETCH_HEAD
```

```powershell
docker compose up -d --force-recreate keycloak-bootstrap
```

```powershell
docker compose logs keycloak-bootstrap
```

Если `git checkout` сообщает о локальных изменениях, остановитесь и не делайте принудительный сброс. Контейнер перед запуском сам убирает символы возврата каретки из скрипта, поэтому копия на флешке без Git тоже запускается, даже если файл остался с окончаниями строк Windows.

В клиент `socoles-frontend` realm `socoles` он записывает:

- Valid redirect URIs: `http://localhost:3000/api/auth/callback/*` и `http://127.0.0.1:3000/api/auth/callback/*`
- Valid post logout redirect URIs: `http://localhost:3000/`, `http://localhost:3000`, `http://127.0.0.1:3000/`, `http://127.0.0.1:3000`
- Realm: Registration выключена, Display name = `Программа для тестирования SQLAM`

Если контейнер bootstrap не стартовал, те же значения выставьте в браузере, не в PowerShell. Откройте `http://localhost:8080`, войдите в Administration Console. Realm `socoles` → Realm settings → Login: Registration выключена, Display name `Программа для тестирования SQLAM`. Затем Clients → `socoles-frontend`: те URI, что перечислены выше. Сохраните. Тома Docker не удаляйте.

### Проверка после обновления

Преподаватель входит по-прежнему через Keycloak, той учётной записью, которая уже есть. Кнопки Register на странице Keycloak больше нет.

Студенты, которые раньше входили по почте, в базе остаются. Чтобы такой студент вошёл по новому правилу, в списке группы заполните фамилию, имя, отчество, личный номер и группу, затем выдайте новую ссылку для пароля. Старые работы ищутся и по прежнему ключу, и по личному номеру, поэтому оценки не затираются.

Откройте `http://localhost:3000` и убедитесь, что вход преподавателя и список группы открываются. К этапу 2 переходите только после этой проверки.

## Этап 2. Флешка для академии

Этот этап — после успешной проверки этапа 1 в браузере.

### Что везти и чего не класть на флешку

На флешку для академии:

- папка программы без `.env`, без `node_modules` и без `backup-*.sql` (каталог `.git` на флешке не обязателен);
- файл образов `socoles-images.tar`;
- установщик Docker Desktop, если на компьютере академии Docker ещё не стоит.

Флешка на 8–16 ГБ: архив образов занимает несколько гигабайт. Ниже буква диска записана как `E:`. Подставьте букву, которую показывает проводник.

На эту флешку не кладите `.env`, файлы `backup-*.sql`, дампы студентов и файлы со ссылками-приглашениями. То же самое не кладите в git и не оставляйте на чужой флешке.

Копирование исходников (`.git` эта команда не берёт, для академии он не нужен):

```powershell
robocopy C:\Users\Amser\socoles-grader E:\socoles-grader /E /XD node_modules .git /XF .env backup-manageclass.sql backup-grader.sql backup-keycloak.sql
```

Код выхода robocopy `1` часто означает, что файлы скопированы. Это не сбой.

### Образы Docker

Имена образов frontend и backend в эту инструкцию не вписаны: их нужно взять из списка. Сначала посмотрите точные пары `имя:тег` для `postgres`, `keycloak`, `frontend` и `backend`:

```powershell
docker compose images
```

В этом репозитории база и Keycloak — `postgres:14` и `quay.io/keycloak/keycloak:24.0`. В команду `docker save` подставьте их, если список показывает именно эти теги, а вместо `ИМЯ_FRONTEND` и `ИМЯ_BACKEND` — строки frontend и backend из того же списка, целиком, как `имя:тег`:

```powershell
docker save -o E:\socoles-images.tar postgres:14 quay.io/keycloak/keycloak:24.0 ИМЯ_FRONTEND ИМЯ_BACKEND
```

Без этих образов компьютер без сети программу не соберёт: базовые образы `node`, `postgres` и `keycloak` тоже должны быть внутри `socoles-images.tar`.

### Компьютер академии

Установите и запустите Docker Desktop, если его ещё нет. Дождитесь готовности. Затем по одной команде:

```powershell
docker load -i E:\socoles-images.tar
```

```powershell
cd E:\socoles-grader
```

```powershell
copy .env.example .env
```

Откройте новый `.env` и придумайте пароли на этом компьютере. В эту инструкцию настоящие пароли не вписывайте. Свои значения нужны для:

- `POSTGRES_PASSWORD`
- `GRADER_RUNNER_PASSWORD`
- `NEXTAUTH_SECRET`
- `KEYCLOAK_CLIENT_SECRET` (тот же секрет, что у клиента Keycloak; в поставке realm-export стоит `change-me`, его лучше сменить и в Keycloak, и в `.env`)
- `INSTRUCTOR_SIGNUP_CODE`
- `NEXTAUTH_URL=http://localhost:3000`
- `KEYCLOAK_LOGOUT_REDIRECT_URI=http://localhost:3000/`

Запуск из уже загруженных образов, без сборки из сети:

```powershell
docker compose up -d --no-build
```

В браузере только `http://localhost:3000`. Контейнер `keycloak-bootstrap` перед запуском убирает возврат каретки из скрипта, так что флешка без Git не зависит от настроек окончаний строк.

Саморегистрация студентов выключена. Registration в Keycloak снова не включайте: студенты заводятся только списком. Преподавателя создайте одним из способов:

1. В `.env` на компьютере академии задайте `KEYCLOAK_INSTRUCTOR_USERNAME`, почту и `KEYCLOAK_INSTRUCTOR_PASSWORD`, затем снова `docker compose up -d`. Скрипт создаст пользователя, если его ещё нет, и пароль в журнал не пишет. Эти три значения не копируйте на флешку с чужими копиями.
2. Либо оставьте эти три строки пустыми, откройте `http://localhost:8080`, войдите в консоль администратора (`KEYCLOAK_ADMIN` и `KEYCLOAK_ADMIN_PASSWORD` из `.env`; если их не задавали, compose подставляет свои значения по умолчанию) и вручную добавьте одного пользователя realm `socoles` с включённой учётной записью.

Потом откройте `http://localhost:3000`, войдите как преподаватель и введите `INSTRUCTOR_SIGNUP_CODE` из `.env`.

### Студенты и попытки

Список группы — файл UTF-8, разделитель точка с запятой. Образец в репозитории: `examples/students-example.txt`.

```text
Фамилия;Имя;Отчество;Личный номер;Группа
Иванов;Иван;Иванович;ВЕ-543875;ИС-21
```

В интерфейсе: Группа → «Загрузить список», затем «Ссылки для пароля». Получится тот же список плюс столбец со ссылкой. Его печатают или раздают на первом занятии. Студент открывает ссылку, дважды вводит пароль и дальше входит личным номером и этим паролем.

Фото курсанта задаётся в форме добавления или изменения этого курсанта, рядом с фамилией и личным номером. Так видно, чей это снимок. Файл JPEG, PNG или WebP, до 500 КБ. Курсант видит его рядом со своим именем. В плотной таблице списка фото нет.

В списке группы строки идут по группам. Можно изменить данные, удалить студента и выдать новую ссылку для пароля. Почта для этого не нужна.

Число попыток задания: `1` — контрольная, несколько — практика, `0` или «Без ограничения» — сколько угодно. Сданная работа остаётся в истории, новая попытка её не затирает.

Файл со ссылками — это уже данные студентов. Его не кладут в git и не оставляют на чужой флешке.

## Чего не делать

- `docker compose down -v` удалит курсы, работы и пользователей Keycloak.
- Не кладите `.env`, дампы и файл со ссылками в git и не оставляйте их на чужой флешке.
- Не включайте обратно Registration в Keycloak: студенты заводятся только списком.
