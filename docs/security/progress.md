# Аудит безопасности 2026-11: ход работы

Ветка `security-2026-11`, worktree `D:\ClaudeCode\projects\Anti-void-security` (от main 2c3291b).
node_modules - junction на основной. Worktree НЕ удалять, `git worktree remove --force` НЕ запускать.

## Этапы
- [x] 0. Worktree, junction
- [ ] 1. Аудит (читаю код, список кандидатов ниже)
- [ ] 2. Починка по одной дыре: тест -> фикс -> npm test -> коммит «Security: #N ...»
- [ ] 3. План (plan-2026-11.md), docs/legal/*, author-todo.md
- [ ] 4. Итог: audit-2026-11.md, npm test зелёный, всё закоммичено
- [ ] 5. Финальный шаг: отчёт в чат + AskUserQuestion по author-todo

## Прочитано целиком (аудит)
- server/index.ts, api.ts, config.ts, ip.ts, wsLink.ts, fsAssets.ts, assetQuota.ts, push.ts, signupNotify.ts, rooms.ts
- server/db.ts: схема, пароли, сессии, баны, права, матии, подпространства, push (остальное - по оглавлению)
- src/network/protocol.ts, authority/RoomAuthority.ts, access.ts, rateLimit.ts, assetTransfer.ts, link.ts, config/net.ts

## Осталось прочитать
- server/lowerspace.ts, backup.ts, assetGc.ts, errorPages.ts, imageCompress/musicCompress workers, migrations
- клиент: хранение токена, dangerouslySetInnerHTML/innerHTML, @ссылки, **жирный**, substitutions (eval?), sw.js
- tools/deploy.mjs, amvera.yml, vite.config.ts, public/, секреты в репо и dist, npm audit
- src/model/schemas.ts (лимиты), profile/stickers/reports схемы

## Кандидаты в дыры (черновик, номера временные)
K1 КРИТ: загрузка ассета по WS (handleChunk -> assets.put) берёт mime из заголовка чанка без проверки; HTTP PUT пускает любой image/* (в т.ч. image/svg+xml). GET /api/assets/<id> отдаёт с этим Content-Type с домена игры -> хранимый XSS, кража токена. RoomAuthority.ts:1782-1802, api.ts:404-431, fsAssets.ts:56
K2 ВЫС: AssetReceiver копит чанки без учёта заявленного размера (до 8192 частей по 8 МБ) -> память. assetTransfer.ts
K3 СРЕД: квота считает только то, на что есть ссылки; загрузка без ссылок не ограничена (диск), has() продлевает жизнь сиротам. assetQuota.ts, api.ts:419
K4 СРЕД: лимитер входа только по IP, 20/мин, без блокировки по аккаунту; hits.clear() при 10 000 ключей. api.ts:99-113
K5 СРЕД: админ определяется по нику из ADMINS; админ может сменить ник -> старый ник свободен -> кто угодно регистрирует его и становится админом. db.ts roleFor/renameUser, api.ts:363
K6 СРЕД: пароль комнаты перебирается повторными HELLO без лимита (и грузит scrypt). RoomAuthority.ts:729-741
K7 СРЕД: ASSET_REQUEST читает целые файлы в память, до 256 id x 20/с, без очереди. RoomAuthority.ts:714,1760
K8 НИЗ: до HELLO сервер разбирает zod'ом кадр до 8 МБ от неавторизованного. index.ts:188-191
K9 НИЗ: push endpoint - любой URL (слепой SSRF от сервера при рассылке). push.ts:13
K10 НИЗ: нет заголовков безопасности (nosniff, frame-ancestors, Referrer-Policy, CSP). index.ts:124, api.ts:52
K11 НИЗ: decodeURIComponent без try в /api/users/<x>/..., /api/resolve/<x> -> 500. api.ts:448,483,575
K12 НИЗ: жалоба на чат: текст цитаты присылает клиент, сервер не сверяет -> подделка цитаты. api.ts:718-722
K13 ИНФО: любой staff получает роль admin в каждой комнате (правка, настройки) и GET /api/subspaces/<id>/data, PUT cover без переключателя прав. access.ts roleOf, api.ts:674,683
K14 ИНФО: rooms.open() грузит любую комнату в память до проверки доступа (10 мин держит). rooms.ts:87
K15 ИНФО: /api/auth/hint отдаёт подсказку пароля любому по нику (фича), лимит 30/мин по IP
K16 ИНФО: scrypt N=16384 (умолчание Node) - приемлемо, ниже рекомендаций OWASP
