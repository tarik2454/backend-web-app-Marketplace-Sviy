# Свій — API маркетплейсу

Сервіс NestJS зберігає профілі, сесії, оголошення, замовлення, відгуки та заявки на рекламу в MongoDB. Його клієнт — сусідній репозиторій `web-app-Marketplace-Sviy`. Next.js обслуговує браузерні маршрути `/api/auth/*` та довідник Нової пошти.

## Локальний запуск

1. Встановіть залежності командою `npm ci`.
2. Перенесіть налаштування з `.env.example` у локальний `.env`. Для `JWT_SECRET` згенеруйте власний секрет командою `openssl rand -hex 32`.
3. Запустіть базу командою `docker compose up -d mongo` або задайте `DB_HOST` для своєї MongoDB. Compose публікує порт 27017 на loopback та зберігає дані в іменованому томі.
4. Запустіть `npm run dev`. Типова адреса API — `http://127.0.0.1:3001`. Для запуску в контейнері задайте `HOST=0.0.0.0`.
5. У фронтенді задайте в `.env.local` наведені нижче адреси. Перезапустіть dev-сервер. Для production передайте `MARKETPLACE_PROXY_ORIGIN` під час збірки Next.js і `MARKETPLACE_API_BASE_URL` під час запуску.

```dotenv
MARKETPLACE_API_BASE_URL=http://127.0.0.1:3001
MARKETPLACE_PROXY_ORIGIN=http://127.0.0.1:3001
NEXT_PUBLIC_API_BASE_URL=
NEXT_PUBLIC_MEDIA_BASE_URL=
```

У такій конфігурації браузер працює з одним origin. Вхід і оновлення сесії проходять через Next.js, який зберігає refresh-токен у HttpOnly cookie. Для розгортання API на окремому публічному домені фронтенд також підтримує `NEXT_PUBLIC_API_BASE_URL` і `NEXT_PUBLIC_MEDIA_BASE_URL`. Дозволені адреси фронтенду для цього режиму задаються в `CORS_ORIGINS`.

Локально фотографії зберігаються в `uploads/catalog` або в каталозі, заданому через `CATALOG_UPLOAD_DIR`. Коли на бекенді задано `CLOUDINARY_URL`, нові фото зберігаються в папці `backend-web-app-Marketplace-Sviy` у Cloudinary. API повертає посилання `/media/…`, які переспрямовують на фото в Cloudinary. Секрет `CLOUDINARY_URL` зберігайте лише в середовищі бекенда.

Для бази з локальними фотографіями виконайте `npm run migrate:catalog-photos` після налаштування `CLOUDINARY_URL`. Команда завантажує кожен файл один раз, додає Cloudinary URL до відповідних оголошень і зберігає попередні посилання. Її можна повторно запустити після переривання. Команда `npm run seed:catalog` уже додає Cloudinary URL до демонстраційних оголошень.

## Вхід через Google

Створіть в Auth0 застосунок типу **Regular Web Application**. Для автентифікації на token endpoint виберіть **Client Secret (Post)**. Увімкніть для нього з’єднання Google (`google-oauth2`). Для production налаштуйте в цьому з’єднанні власні облікові дані Google OAuth. [Налаштування Google в Auth0](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/google)

Додайте до **Allowed Callback URLs** повну адресу маршруту фронтенду. Для локального запуску це `http://localhost:3000/api/auth/google/callback`. Для розгорнутого застосунку вкажіть його HTTPS-адресу з тим самим шляхом.

| Сервер | Налаштування |
| --- | --- |
| NestJS | Встановіть `AUTH0_ISSUER_URL` (наприклад, `https://your-tenant.eu.auth0.com/`), `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` і `AUTH0_CALLBACK_URL`. Адреса callback має точно збігатися з адресою в Auth0. |
| Next.js | Встановіть такий самий `AUTH0_ISSUER_URL`, браузерний `APP_ORIGIN` (локально `http://localhost:3000`) і внутрішню адресу NestJS у `MARKETPLACE_API_BASE_URL`. |

Після зміни налаштувань перезапустіть обидва сервери. Користувач із наявним профілем може увійти за паролем, відкрити «Мої дані» та підтвердити прив’язку Google поточним паролем.

## Демонстраційний каталог

З кореня репозиторію виконайте `npm run seed:catalog` (Node.js 22.9+). Команда бере `DB_HOST` із середовища або з `.env` і додає продавчиню Бабу Галю та по 30 демонстраційних оголошень у кожну категорію й підкатегорію. До цього набору входять три оголошення зі старого фронтенда — сало, вареники з картоплею і виноградний джем. Повторний запуск додає відсутні записи без дублікатів і заповнює порожні галереї активних демонстраційних карток. Для продавчині генерується випадковий пароль.

Демонстраційні обкладинки зберігаються у Cloudinary. Зображення `catalog-product-*.jpg` згенеровано за допомогою ImageGen для окремих товарів. Варіанти фасування одного товару використовують ту саму обкладинку. Повторний запуск сиду оновлює попередні обкладинки категорій для цих оголошень. Галерею «Сальце» перенесено зі старого фронтенда.

- Вареники з картоплею — [Warenyky.jpg](https://commons.wikimedia.org/wiki/File:Warenyky.jpg), Kagor, корекція яскравості Off-shell. Зображення зменшено. [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
- Виноградний джем — [баночки виноградного желе](https://commons.wikimedia.org/wiki/File:Placing_grape_jelly_on_counter_to_cool_using_jar_lifter.jpg), Colorado State University Extension. Зображення кадровано і зменшено. [CC0](https://creativecommons.org/publicdomain/zero/1.0/).


## Модулі

| Розділ | Маршрути |
| --- | --- |
| Акаунт | `/api/account/user/` — реєстрація, вхід, оновлення сесії, профіль та відновлення пароля |
| Каталог | `/api/catalog/category/`, `/api/catalog/adverts/`, `/api/catalog/adverts/mine/` |
| Фото | `POST /api/catalog/images/multiple_create/`, читання за повернутим URL у `/media/` |
| Замовлення | `POST /api/orders/` із заголовком `Idempotency-Key`, списки покупця та продавця, скасування і зміна статусу |
| Відгуки | `/api/reviews/`, `/api/reviews/mine/` |
| Реклама | `POST /api/marketing/inquiries/` |

Для роботи довідника перевізника задайте `NOVA_POSHTA_API_KEY` у серверному середовищі фронтенду.

Для листів відновлення пароля задайте `RESEND_API_KEY` та підтверджену адресу відправника `AUTH_EMAIL_FROM`. Інтеграційний тест приймає лист локальним HTTP-сервером.

Демонстраційний Socket.IO чат із попередньої версії запускається окремо за прапорцем `ENABLE_DEMO_CHAT=true` на порту 3002. Для сценаріїв маркетплейсу він не потрібен.

## Перевірка

```sh
npm run build
npm test -- --runInBand
MONGODB_TEST_URI=mongodb://127.0.0.1:27017 npm run test:e2e -- --runInBand
```

Інтеграційні тести створюють окрему базу з випадковим ім’ям, виконують HTTP-запити через NestJS і видаляють цю тестову базу після завершення.
