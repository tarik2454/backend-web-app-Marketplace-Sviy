# Marketplace Sviy API operations

## Identify the affected deployment

Development PRs target `stage`. Releases go from `stage` to `prod`. In Vercel, match the deployment commit to the GitHub commit and select its Preview or Production logs. Use the request time, method, route and HTTP status to locate the failure. Build errors appear in build logs. Requests and startup failures appear in runtime logs.

## Check the API and MongoDB

Request `/api/catalog/category/` on the affected backend. A successful response contains a `results` array. If the storefront fails while the backend request succeeds, verify the storefront's proxy origin and runtime API URL against the [deployment settings](README.md#deployment).

For local MongoDB, run `docker compose ps mongo` and `docker compose logs --tail=50 mongo`. Test connectivity with `docker compose exec mongo mongosh --quiet --eval 'db.adminCommand({ping: 1}).ok'`. The expected result is `1`. For a hosted database, check its availability, network access and the deployment's `DB_HOST`. A startup validation error identifies which setting needs attention. Keep credential values out of logs and issue reports.

## Diagnose catalog photos

An upload requires an active advert owned by the signed-in user and up to five JPG or PNG photos in total. For a rejected upload, check the HTTP status, the advert ID, file type and existing gallery size. For a storage error, inspect the backend logs and Cloudinary activity at the same timestamp. Confirm that `CLOUDINARY_URL` belongs to the intended deployment environment, then redeploy after correcting its settings.

For a missing photo, request the stored `/media/…` URL and inspect the response. Cloudinary-backed photos redirect to the provider. Local photos are served from `CATALOG_UPLOAD_DIR` or `uploads/catalog`. Check the expected asset in the corresponding store. Existing local galleries have a [dedicated migration](README.md#demo-catalog-and-photo-migration).

## Investigate a failed check

Open **Backend CI → verify** on the PR. Gitleaks scans the checked-out files before dependencies are installed. For a genuine credential, revoke or rotate it and remove it from the change. To reproduce a lint, build, unit or HTTP test failure, run the matching [check](README.md#checks). HTTP tests require a local MongoDB instance and create an isolated database for the run.
