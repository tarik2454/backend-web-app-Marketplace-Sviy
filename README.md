# Marketplace Sviy API

Marketplace Sviy connects shoppers with local Ukrainian producers. This NestJS service powers the storefront's accounts, sessions, product listings and photos, orders, reviews, and advertising inquiries. It stores application data in MongoDB.

[Production API](https://backend-web-app-marketplace-sviy.vercel.app/api/catalog/category/) · [Storefront repository](https://github.com/tarik2454/web-app-Marketplace-Sviy)

## Quick start

Use Node.js 22.9 or later and npm. Run MongoDB 7 with Docker Compose or provide a MongoDB connection URI in `DB_HOST`.

```sh
git clone https://github.com/tarik2454/backend-web-app-Marketplace-Sviy.git
cd backend-web-app-Marketplace-Sviy
npm ci
cp .env.example .env
docker compose up -d mongo
```

Generate a local signing secret with `openssl rand -hex 32` and set `JWT_SECRET` to the output in `.env`. The example points `DB_HOST` to the local Compose database. Compose binds MongoDB to `127.0.0.1:27017` and stores its data in a named volume.

```sh
npm run dev
```

The API listens on `http://127.0.0.1:3001`. Set `HOST=0.0.0.0` when running the API inside a container that needs to accept connections from outside the container.

## API documentation

After starting the API, open [Swagger UI](http://127.0.0.1:3001/docs) or fetch the [OpenAPI document](http://127.0.0.1:3001/docs/openapi.json). The application generates the document from its controllers and DTOs. For authenticated endpoints, use **Authorize** with an access token.

Swagger is enabled outside production by default. Set `ENABLE_SWAGGER=true` to enable it in a production environment, or set `ENABLE_SWAGGER=false` to turn it off locally.

## Usage

Fetch the public category tree to check that the API and MongoDB are reachable.

```sh
curl -fsS http://127.0.0.1:3001/api/catalog/category/
```

| Feature   | Routes                                                                              |
| --------- | ----------------------------------------------------------------------------------- |
| Accounts  | `/api/account/user/` for registration, sessions, profiles, and password recovery    |
| Catalog   | `/api/catalog/category/`, `/api/catalog/adverts/`, and `/api/catalog/adverts/mine/` |
| Photos    | `POST /api/catalog/images/multiple_create/` and the returned `/media/…` URLs        |
| Orders    | `POST /api/orders/` with `Idempotency-Key`, plus buyer and seller order workflows   |
| Reviews   | `/api/reviews/` and `/api/reviews/mine/`                                            |
| Marketing | `POST /api/marketing/inquiries/`                                                    |

The review list accepts `ordering=created_at` or `ordering=-created_at`. Purchase and sale lists also support sorting by `number` and `total` in either direction. Use the returned `next` and `previous` links to retain the active search and filters.

### Connect the storefront

Set these values in the [frontend's `.env.local`](https://github.com/tarik2454/web-app-Marketplace-Sviy#quick-start) to use the Next.js proxy locally.

```dotenv
MARKETPLACE_API_BASE_URL=http://127.0.0.1:3001
MARKETPLACE_PROXY_ORIGIN=http://127.0.0.1:3001
NEXT_PUBLIC_API_BASE_URL=
NEXT_PUBLIC_MEDIA_BASE_URL=
```

Next.js handles the browser-facing authentication routes and stores the refresh token in an HttpOnly cookie. For direct browser calls to a separate API origin, configure the frontend's public API and media URLs and list the allowed storefront origins in the backend's `CORS_ORIGINS`. Set `NOVA_POSHTA_API_KEY` in the frontend's server environment to enable the carrier directory.

### Optional integrations

- **Google sign-in.** Create an Auth0 Regular Web Application, select **Client Secret (Post)** for token endpoint authentication, and enable its Google connection. Set `AUTH0_ISSUER_URL`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET`, and `AUTH0_CALLBACK_URL` together in the backend. Register the exact frontend callback URL in Auth0. Use `http://localhost:3000/api/auth/google/callback` locally and the storefront's HTTPS URL with the same path for production. Give the frontend the same issuer, its own `APP_ORIGIN`, and the backend URL in `MARKETPLACE_API_BASE_URL`. Existing users can link Google from their profile after signing in with their password. [Auth0 Google setup](https://auth0.com/docs/authenticate/identity-providers/social-identity-providers/google)
- **Password recovery email.** Set `RESEND_API_KEY` and `AUTH_EMAIL_FROM` to a verified sender address.
- **Product photos.** Local uploads use `uploads/catalog` or `CATALOG_UPLOAD_DIR`. With `CLOUDINARY_URL` set in the backend, new uploads go to Cloudinary and the returned `/media/…` URLs redirect there.
- **Demo chat.** Set `ENABLE_DEMO_CHAT=true` to start the legacy Socket.IO gateway on port `3002` during local development.

### Demo catalog and photo migration

Run `npm run seed:catalog` against your local database to add demo listings and the demo seller. The seed can be rerun and fills missing records and galleries.

For a database with legacy local product photos, set `DB_HOST` and `CLOUDINARY_URL`, then run `npm run migrate:catalog-photos`. The migration uploads local files to Cloudinary, preserves their existing public links, and can be resumed after interruption.

Demo photo credits include [Warenyky.jpg](https://commons.wikimedia.org/wiki/File:Warenyky.jpg) by Kagor, with brightness correction by Off-shell, resized under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/), and [grape jelly jars](https://commons.wikimedia.org/wiki/File:Placing_grape_jelly_on_counter_to_cool_using_jar_lifter.jpg) by Colorado State University Extension, cropped and resized under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The `catalog-product-*.jpg` covers were generated with ImageGen. The salo gallery was carried over from the previous storefront.

## Checks

From a clean checkout, run `npm ci`, start the local MongoDB with `docker compose up -d mongo`, then run the same application checks as CI.

```sh
npm run lint:check
npm run build
npm test -- --runInBand
NODE_ENV=test MONGODB_TEST_URI=mongodb://127.0.0.1:27017/sviy_ci npm run test:e2e -- --runInBand
```

The API integration tests use a randomly named MongoDB database and drop that test database when the suite finishes. They capture password recovery emails with a local HTTP server. Run `npm run lint` to apply ESLint fixes. A local development install sets up Husky. On commit it runs ESLint with Prettier on staged TypeScript and formats staged Markdown, JSON, YAML and JavaScript configuration files.

When changing a catalog response, update the controller or DTO used to generate [OpenAPI](http://127.0.0.1:3001/docs/openapi.json) and the HTTP assertions in [the marketplace suite](test/marketplace.e2e-spec.ts). The suite exercises category trees, listing details and paginated catalog results.

## Project structure

| Path                                                         | Responsibility                                                     |
| ------------------------------------------------------------ | ------------------------------------------------------------------ |
| [`src/main.ts`](src/main.ts)                                 | Starts the NestJS application                                      |
| [`src/bootstrap/`](src/bootstrap)                            | HTTP application setup and Swagger documentation                   |
| [`src/scripts/`](src/scripts)                                | Demo catalog seed data and photo migration                         |
| [`src/modules/`](src/modules)                                | Accounts, authentication, products, orders, reviews, and inquiries |
| [`src/config/`](src/config), [`src/database/`](src/database) | Environment validation and MongoDB connection                      |
| [`test/`](test)                                              | Jest configuration and HTTP integration tests                      |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml)       | Backend build and test workflow                                    |

## Deployment

Open feature and fix pull requests into `stage`, the default branch. Release by opening a pull request from `stage` into `prod`. Both branches require a pull request and a green `verify` check. GitHub Actions uses Node.js 22 and MongoDB 7 for the build and tests and runs `verify` again on the final `prod` commit.

Vercel uses the **NestJS** preset and **Node.js 26.x**. Its Production environment tracks `prod`. Other branches use Preview deployments. Set the following backend variables in the corresponding Vercel environment.

| Variable                                                                           | Purpose                                                                    |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `DB_HOST`                                                                          | MongoDB connection URI for that environment                                |
| `JWT_SECRET`                                                                       | Signing secret of at least 32 bytes                                        |
| `CORS_ORIGINS`                                                                     | Comma-separated storefront origins when the browser calls the API directly |
| `CLOUDINARY_URL`                                                                   | Backend-only Cloudinary credentials for persistent product photos          |
| `RESEND_API_KEY`, `AUTH_EMAIL_FROM`                                                | Password recovery email credentials and sender                             |
| `AUTH0_ISSUER_URL`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET`, `AUTH0_CALLBACK_URL` | Google sign-in settings for the corresponding storefront origin            |

For the released frontend, set `MARKETPLACE_PROXY_ORIGIN` to the backend origin at build time and `MARKETPLACE_API_BASE_URL` at runtime. After deployment, check the production API.

```sh
curl -fsS https://backend-web-app-marketplace-sviy.vercel.app/api/catalog/category/
```

## Documentation and support

- [Backend operations runbook](RUNBOOK.md)
- [Authentication API](https://github.com/tarik2454/web-app-Marketplace-Sviy/blob/stage/docs/auth-api-contract.md)
- [Account API](https://github.com/tarik2454/web-app-Marketplace-Sviy/blob/stage/docs/account-api-contract.md)
- [Order API](https://github.com/tarik2454/web-app-Marketplace-Sviy/blob/stage/docs/order-api-contract.md)
- [Storefront deployment runbook](https://github.com/tarik2454/web-app-Marketplace-Sviy/blob/stage/docs/deployment.md)

Report bugs in [GitHub Issues](https://github.com/tarik2454/backend-web-app-Marketplace-Sviy/issues) with the affected route, expected behavior, and steps to reproduce it. The repository is maintained by [@tarik2454](https://github.com/tarik2454).
