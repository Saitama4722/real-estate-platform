# Centreal — развёртывание на сервере Beget

Сервер: Beget VPS, Ubuntu 24.04, 2 vCPU / 4 ГБ / 40 ГБ NVMe, Docker 29, Compose v5,
IP `217.114.1.193`. Домена пока нет — сайт работает по IP, переход на `centreal.ru`
с HTTPS делается правкой настроек (раздел «Переход на домен»).

> ⛔ Docker запускается **только на сервере**. На рабочих компьютерах с Windows
> Docker не используется — ни сборка, ни проверки.

## Что запускается

| Сервис | Что делает | Наружу |
| --- | --- | --- |
| `caddy` | принимает все запросы, раздаёт их сервисам, позже — HTTPS | порты 80 и 443 |
| `frontend` | сайт (Next.js) | нет |
| `backend` | API и админка Django (gunicorn, 3 процесса) | нет |
| `celery` | фоновые задачи: фото, уведомления в Telegram | нет |
| `celery-beat` | задачи по расписанию (очистка токенов в 04:00) | нет |
| `db` | PostgreSQL 18 | **нет** |
| `redis` | очередь задач | **нет** |

Маршруты Caddy: `/api/…`, `/admin/…`, `/static/…` → Django; `/media/…` → файлы
(только при `MEDIA_STORAGE_BACKEND=local`); всё остальное → сайт.

---

## 1. Подготовка сервера (один раз)

Подключиться: `ssh root@217.114.1.193`

Файрвол — открыть только SSH и веб:

```bash
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw enable
ufw status
```

> База и Redis не публикуют порты вообще, поэтому из интернета недоступны даже
> без файрвола. Порты наружу открывает только `caddy`.

## 2. Первая установка

```bash
cd /opt
git clone -b design-system-audit <адрес-репозитория> centreal
cd /opt/centreal
mkdir -p deploy/backups
cp deploy/.env.prod.example deploy/.env.prod
nano deploy/.env.prod
```

В `deploy/.env.prod` заполнить пустые значения (подсказки — в комментариях файла).
Секретный ключ и пароль базы сгенерировать так:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(50))"   # DJANGO_SECRET_KEY
python3 -c "import secrets; print(secrets.token_hex(24))"       # POSTGRES_PASSWORD
```

> ⚠ Все переменные Django — с префиксом `DJANGO_` (`DJANGO_SECRET_KEY`, не
> `SECRET_KEY`). Без префикса их никто не читает.

Чтобы не писать длинную команду каждый раз, задать сокращение (действует до
выхода из SSH; можно добавить в `~/.bashrc`):

```bash
alias dc='docker compose -f /opt/centreal/docker-compose.prod.yml --env-file /opt/centreal/deploy/.env.prod'
```

Дальше выбрать **один** из вариантов.

### Вариант А — перенести данные с основного компьютера (рекомендуется)

Все данные (пользователи, собственники, объект PID000001) есть только в базе
основного компьютера. Переносятся файлом `pg_dump`:

1. На основном компьютере (сайт остановлен) сделать дамп — см. CLAUDE.md, раздел
   «Each machine has its OWN PostgreSQL».
2. Скопировать его на сервер:
   ```bash
   scp real_estate_db.dump root@217.114.1.193:/opt/centreal/deploy/backups/
   ```
3. На сервере запустить только базу и восстановить дамп:
   ```bash
   dc up -d db
   dc exec -T db pg_restore -U postgres -d real_estate_db --clean --if-exists --no-owner /backups/real_estate_db.dump
   ```
   (`-U` и `-d` — значения `POSTGRES_USER` и `POSTGRES_DB` из `.env.prod`.)
4. Запустить всё:
   ```bash
   dc up -d --build
   ```
   `backend` при старте сам применит новые миграции. Администратор создаваться
   не будет — в восстановленной базе он уже есть.
5. **⛔ Сразу после восстановления — сменить пароли всех суперпользователей.**
   В базе с рабочего компьютера есть учётки для локальной разработки с
   известными паролями; на публичном сервере это открытая дверь в админку.
   Посмотреть, кто есть кто:
   ```bash
   dc exec backend python manage.py shell -c "from users.models import User; [print(u.pk, u.email, u.role, u.is_active) for u in User.objects.filter(is_superuser=True)]"
   ```
   Для каждой нужной учётки задать новый пароль:
   ```bash
   dc exec backend python manage.py changepassword <email>
   ```
   Учётки только для локальной разработки — отключить (не удалять):
   ```bash
   dc exec backend python manage.py shell -c "from users.models import User; User.objects.filter(email='<email>').update(is_active=False)"
   ```

> ⛔ **Никогда не восстанавливать дамп на сервере, не выполнив шаг 5.** Это
> касается любого восстановления, не только первого.

### Вариант Б — пустая база

В `.env.prod` заполнить `INITIAL_ADMIN_EMAIL` и `INITIAL_ADMIN_PASSWORD`
(пароль — не из одних цифр, не короче 8 символов), затем:

```bash
dc up -d --build
```

После первого входа в админку **удалить** строку с паролем из `.env.prod` и
выполнить `dc up -d backend`.

### Проверка

Первая сборка идёт 5–15 минут. Затем:

```bash
dc ps                      # все сервисы running, backend — healthy
curl -I http://217.114.1.193/
curl -I http://217.114.1.193/admin/login/
```

Открыть в браузере `http://217.114.1.193`.

> Если главная сразу после первой сборки показывает пустые блоки — подождать
> 1–2 минуты и обновить. Во время сборки образа сайт не может обратиться к API, поэтому
> страницы, собранные заранее, обновляются уже на работающем сервере.

## 3. Логи

```bash
dc logs -f --tail=100              # все сервисы
dc logs -f --tail=100 backend      # один сервис: backend / frontend / celery / celery-beat / caddy / db
```

В первых строках `backend` Django пишет, к какой базе подключился и какое
хранилище фото использует (`[Centreal] DB …`, `[Centreal] MEDIA …`) — их стоит
проверить после каждого изменения `.env.prod`.

## 4. Обновление сайта

```bash
cd /opt/centreal
git pull
dc up -d --build
```

Пересобираются только изменившиеся образы; миграции применяются при старте `backend`.

После пересборки (особенно если за день их было несколько) убрать старый кэш сборки,
кэш последних суток останется, следующая сборка будет быстрой (§8):

```bash
docker builder prune -f --filter until=24h
```

## 5. Резервная копия базы с сервера

```bash
dc exec -T db pg_dump -U postgres -Fc real_estate_db > deploy/backups/real_estate_db_$(date +%F).dump
```

Папка `deploy/backups/` не попадает в git — в дампах пароли и контакты клиентов.

## 6. Переход на домен centreal.ru

1. У регистратора создать A-запись `centreal.ru` → `217.114.1.193` и для `www`
   A-запись или CNAME на `centreal.ru`. Дождаться, пока `dig +short centreal.ru @8.8.8.8`
   покажет этот IP. AAAA-записей быть не должно (иначе Let's Encrypt пойдёт по IPv6).
2. В `deploy/.env.prod` изменить (без кавычек):
   ```
   SITE_ADDRESS=centreal.ru, www.centreal.ru
   CANONICAL_HOST=centreal.ru
   PUBLIC_IP=217.114.1.193
   DJANGO_ALLOWED_HOSTS=centreal.ru,www.centreal.ru,217.114.1.193,backend,localhost
   CSRF_TRUSTED_ORIGINS=https://centreal.ru,https://www.centreal.ru
   CORS_ALLOWED_ORIGINS=https://centreal.ru,https://www.centreal.ru
   SITE_URL=https://centreal.ru
   NEXT_PUBLIC_SITE_URL=https://centreal.ru
   NEXT_PUBLIC_API_URL=https://centreal.ru/api
   ```
3. Пересобрать сайт (адреса `NEXT_PUBLIC_*` вшиваются при сборке) и перезапустить остальное:
   ```bash
   dc up -d --build frontend
   dc up -d
   ```
4. Caddy сам получит сертификаты Let's Encrypt (это видно в `dc logs caddy`) и
   начнёт перенаправлять HTTP на HTTPS. Дальше:
   - `www.centreal.ru` → 301 на `https://centreal.ru` (тот же путь);
   - `http://217.114.1.193` → 301 на `https://centreal.ru`;
   - cookie сессии и CSRF становятся `Secure` сами, потому что `SITE_URL` начинается
     с `https://` (`backend/config/settings.py`).
5. HSTS пока не включён. Включать, только когда HTTPS поработает без проблем.

Вернуться к режиму «только IP»: `SITE_ADDRESS=:80`, `CANONICAL_HOST=` и `PUBLIC_IP=`
пустые, адреса снова `http://217.114.1.193` (как в `.env.prod.example`), затем шаг 3.

## 7. Полезное

```bash
dc restart backend                                  # перезапустить сервис
dc exec backend python manage.py createsuperuser    # создать администратора вручную
dc exec backend python manage.py check_media_storage   # проверить доступ к R2 (ничего не загружает)
dc down                                             # остановить всё (данные сохраняются)
```

> ⛔ Никогда не выполнять `dc down -v` — флаг `-v` удаляет тома, то есть **базу данных**.

## 8. Место на диске и автоматическая очистка

База (`centreal_pgdata`) и медиа (`centreal_media`) лежат в **томах Docker**.

> ⛔ Никогда не выполнять `docker system prune -a`, `docker volume prune`,
> `docker volume rm` и `dc down -v`: они удаляют тома, то есть базу и файлы.
> Удалять можно только то, чем ничего не пользуется: висячие образы и старый
> кэш сборки.

Ручная очистка (безопасная):

```bash
df -h / && docker system df                       # что занимает место
docker image prune -f                             # висячие образы старых сборок
docker builder prune -f --filter until=24h        # кэш сборки старше суток
journalctl --vacuum-size=200M
apt-get clean
```

Автоматика (уже установлена 2026-10-18; повторить на новом сервере):

```bash
cd /opt/centreal
install -m 755 deploy/docker-hygiene.sh /usr/local/sbin/centreal-docker-hygiene.sh
install -m 644 deploy/centreal-docker-hygiene.cron /etc/cron.d/centreal-docker-hygiene
mkdir -p /etc/systemd/journald.conf.d
install -m 644 deploy/journald-centreal.conf /etc/systemd/journald.conf.d/99-centreal.conf
systemctl restart systemd-journald
```

- **Каждое воскресенье в 05:00 по Москве** (02:00 UTC) скрипт удаляет висячие
  образы и кэш сборки старше 3 дней (до 2026-10-27 было 7 дней). Журнал: `/var/log/centreal-docker-hygiene.log`
  (последние 200 строк).
- **Логи контейнеров** ограничены в `docker-compose.prod.yml` (`x-logging`):
  3 файла по 10 МБ на контейнер. Изменение только `logging` применяется
  командой `dc up -d`, пересборка не нужна.
- **Журнал systemd** ограничен 200 МБ.

Замер 2026-10-27: место занимает **кэш сборки**, а не данные. После ~10 пересборок за неделю
кэш вырос до 7,1 ГБ (`/var/lib/containerd` 8,2 ГБ), а база (69 МБ), медиа (18 МБ, 78 файлов)
и дампы (2,9 МБ) вместе меньше 100 МБ. Еженедельный cron работает (2026-10-25 освободил
330 МБ), но фильтр «старше 7 дней» не успевает за частыми пересборками. Поэтому после
пересборки выполняем `docker builder prune -f --filter until=24h` (§4): в этот раз
освобождено 3 ГБ (`/` 14G → 11G), кэш 7,1 → 4,2 ГБ, тома не тронуты, сайт отвечал 200.

## 9. Резервные копии базы (автоматически, каждый день)

**Что делается:** каждый день в **03:30 по Москве** (00:30 UTC) скрипт
`/usr/local/sbin/centreal-db-backup.sh` (исходник: `deploy/db-backup.sh`)
снимает `pg_dump -Fc` базы `real_estate_db` в
`/root/backups/real_estate_db-ГГГГ-ММ-ДД.dump` (папка 700, файлы 600),
проверяет его `pg_restore --list` и хранит **14 последних дневных + 8 последних
воскресных** копий. Удаляются только файлы с именем ровно такого вида. Журнал:
`/var/log/centreal-db-backup.log`. Если копия не создалась или не прошла
проверку, в Telegram-группу (бот из `deploy/.env.prod`) уходит короткое
сообщение.

Установка (уже сделано 2026-10-18; повторить на новом сервере):

```bash
cd /opt/centreal
install -m 700 deploy/db-backup.sh /usr/local/sbin/centreal-db-backup.sh
install -m 644 deploy/centreal-db-backup.cron /etc/cron.d/centreal-db-backup
/usr/local/sbin/centreal-db-backup.sh && tail -3 /var/log/centreal-db-backup.log
```

**Проверка копии (безопасно, раз в месяц):** восстанавливает свежую копию во
**временную** базу `real_estate_db_restoretest`, сравнивает число строк
ключевых таблиц с рабочей базой и удаляет только временную:

```bash
bash /opt/centreal/deploy/db-restore-test.sh                 # самая свежая копия
bash /opt/centreal/deploy/db-restore-test.sh /root/backups/real_estate_db-2026-10-18.dump
```

**Восстановление рабочей базы из копии (авария).** ⚠ Заменяет ВСЕ данные в
`real_estate_db` состоянием на момент копии. Сначала проверьте копию командой
выше.

```bash
cd /opt/centreal
dc stop backend celery celery-beat frontend                 # никто не пишет в базу
/usr/local/sbin/centreal-db-backup.sh                        # копия ТЕКУЩЕГО состояния на всякий случай
dc exec -T db pg_restore -U postgres -d real_estate_db --clean --if-exists --no-owner \
  < /root/backups/real_estate_db-ГГГГ-ММ-ДД.dump
dc up -d                                                     # миграции применятся при старте backend
```

Проверить после: `curl -sI https://centreal.ru/` → 200, число заявок/объектов
в кабинете. ⛔ После восстановления копии с другого компьютера (дампа рабочего
стола) — сразу смените пароли суперадминов (см. «Вариант А»).

> Копии лежат на том же сервере, что и база: если пропадёт сервер, пропадут и
> они. Регулярно забирайте копию куда-нибудь ещё (см. CLAUDE.md → «Резервные
> копии»).

## 10. fail2ban (защита SSH) — бан НИКОГДА не блокирует сайт

На сервере работает fail2ban с одной тюрьмой `sshd`. Наши настройки лежат в
`deploy/fail2ban-centreal.local` → `/etc/fail2ban/jail.d/zz-centreal.local`:
бан только на **порт 22** (действие `iptables-ipset-proto6`, `port = ssh`),
`maxretry = 10` за 10 минут, бан на 10 минут, IP владельца в `ignoreip`.
Сайт (80/443) забаненному адресу остаётся доступен.

```bash
install -m 644 deploy/fail2ban-centreal.local /etc/fail2ban/jail.d/zz-centreal.local
fail2ban-client -t && systemctl restart fail2ban
fail2ban-client status sshd                 # кто забанен
fail2ban-client set sshd unbanip 1.2.3.4    # разбанить один адрес
iptables -S | grep f2b                      # правило должно содержать --dports 22
```

Если забанили вас самих и SSH недоступен — веб-консоль Beget (VNC):
`fail2ban-client set sshd unbanip ВАШ_IP` (или `fail2ban-client unban --all`).

Снаружи забрать свежую копию базы на компьютер: `scripts\pull_db_backup.ps1`
(одна попытка, `BatchMode=yes`, `ConnectTimeout=10`, без повторов).

## 11. Кэширование в браузере (2026-10-26)

Проверено `curl -sI` с сервера (`--resolve centreal.ru:443:217.114.1.193`):

| Что | Cache-Control | Кто отдает |
| --- | --- | --- |
| `/media/*` фото | `public, max-age=31536000, immutable` (раньше не было, только ETag/Last-Modified) | Caddy `file_server` из тома `media` |
| `/media/imports/*` | `private, no-store` | Caddy |
| `/_next/static/*` | `public, max-age=31536000, immutable` (от Next.js, Caddy не трогает) | Next.js |
| HTML-страницы | оставлено как есть (`no-store` / `s-maxage=60`) | Next.js |
| `/api/*` JSON | без заголовков кэша, не менять (CRM и личные данные) | Django |

Почему `immutable` безопасен для `/media/`: все 15 полей загрузки используют `UniqueUploadTo`
(ключ `<папка>/<год>/<месяц>/<uuid4>.<расширение>`), хранилище не перезаписывает файлы
(`file_overwrite: False`), производные (thumb/medium/large) при пересоздании получают НОВЫЙ ключ.
Единственная команда, пишущая в существующие ключи, `migrate_media_to_r2`, копирует те же
байты. Поэтому по одному URL содержимое не меняется. Заголовок ставится только если файл
существует (`file {path}` в Caddyfile), чтобы 404 не закэшировался на год.

Сжатие (`encode zstd gzip`) уже включено: HTML, JSON, CSS, JS, SVG сжимаются, JPEG нет
(Caddy не сжимает уже сжатые типы).

### Применить изменение Caddyfile без простоя

```
cd /opt/centreal
DC="docker compose -f docker-compose.prod.yml --env-file deploy/.env.prod"
$DC exec -T caddy cat /etc/caddy/Caddyfile > /root/Caddyfile.prev      # копия для отката
git pull --ff-only
# git заменяет файл целиком, а bind-mount одного файла держит СТАРЫЙ inode:
# поэтому новый файл кладем в контейнер явно, проверяем и перезагружаем.
$DC exec -T caddy sh -c 'cat > /tmp/Caddyfile' < deploy/Caddyfile
$DC exec -T caddy caddy validate --config /tmp/Caddyfile --adapter caddyfile
$DC exec -T caddy caddy reload --config /tmp/Caddyfile --adapter caddyfile
```

Откат: тот же путь с `/root/Caddyfile.prev` вместо нового файла. После `docker compose up -d caddy`
(пересоздание контейнера) Caddy читает уже актуальный `deploy/Caddyfile`.

## 12. Тайлы карты через наш сервер (2026-10-27)

Зачем: из части российских сетей `tile.openstreetmap.org` не открывается совсем (обрыв TLS),
и у посетителя без VPN карта была серой, с маркерами. Сам сервер до OSM доходит
(`curl` с сервера: 200, ~0,3 с). Поэтому браузер берет тайлы с нашего домена:
`https://centreal.ru/tiles/{z}/{x}/{y}.png`.

Путь запроса: браузер → Caddy (`handle /tiles/*` в `deploy/Caddyfile`: только GET/HEAD и
`/tiles/<z 0-19>/<x>/<y>.png`, все остальное 404; Cookie и Authorization вырезаются) →
сервис `tiles` (nginx, `deploy/tiles/default.conf.template`, портов не публикует) →
`tile.openstreetmap.org`.

- **В OSM уходят только** `Host`, `User-Agent` (`Centreal/1.0 (...; contact: <NOMINATIM_CONTACT_EMAIL>)`),
  `Referer: https://centreal.ru/` и `Accept`. IP посетителя, его куки и браузерный UA в OSM не уходят.
- **Кэш на диске:** том `centreal_tiles_cache` (`/var/cache/nginx/tiles`), потолок **1 ГБ**
  (`max_size=1g`, nginx сам вытесняет старое), неиспользуемые тайлы удаляются через 30 дней.
  Тайл хранится 7 дней; кэшируется только ответ 200, ошибки OSM не кэшируются.
- **Браузеру:** `Cache-Control: public, max-age=604800` для тайла, `no-store` для ошибки.
  Заголовок `X-Tile-Cache: HIT|MISS|...` показывает, откуда тайл.
- **Лимит:** 20 запросов/с с одного IP, всплеск до 200, сверх этого 429. Ключ лимита
  `X-Forwarded-For`, который ставит сам Caddy (подделать снаружи нельзя).
- **Атрибуция обязательна:** на каждой карте «© OpenStreetMap contributors» со ссылкой
  на https://www.openstreetmap.org/copyright. Не убирать: тайлы по-прежнему от OSM.
- **Запасной вариант во фронтенде:** если наш `/tiles/...` вернул ошибку, Leaflet один раз
  пробует этот тайл напрямую с OSM (`OSM_TILE_EVENT_HANDLERS`), без повторов.

Проверить:

```
curl -sI --resolve centreal.ru:443:217.114.1.193 https://centreal.ru/tiles/10/618/357.png | grep -iE "HTTP|x-tile-cache|cache-control"
$DC logs --tail=20 tiles      # строки вида "... 200 32743 cache=HIT up=- 0.000s"
$DC exec -T tiles du -sh /var/cache/nginx/tiles </dev/null
```

Изменить конфиг nginx: правка `deploy/tiles/default.conf.template`, затем `git pull --ff-only`
и `$DC up -d tiles` (шаблон читается только при старте контейнера; на сайт это влияет
секунды, пока nginx перезапускается, остальное работает).

**Очистить кэш** (например, если закэшировалось что-то не то). Том НЕ удалять
(`docker volume rm` / `prune` / `down -v` запрещены, §8), чистить содержимое:

```
$DC exec -T tiles sh -c 'rm -rf /var/cache/nginx/tiles/*' </dev/null
$DC restart tiles
```

Отключить прокси (вернуть прямые тайлы OSM): `OSM_TILE_URL` в
`frontend/src/components/address/addressMapConstants.ts` → прямой URL, пересобрать `frontend`.

⚠ Пересобирать только frontend надо с `--no-deps`: `$DC up -d --build --no-deps frontend`.
Без него `--build` пересобирает и зависимость `backend` и пересоздает его контейнер
(2026-10-27: так backend перезапустился на несколько секунд, хотя код не менялся).
