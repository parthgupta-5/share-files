# Share.

**Files. From here to anywhere.** An account-free file transfer app. Upload a file, share its six-digit code, and close the sender’s browser. The recipient can download the original file until the transfer expires.

![Share in light mode with the Send Files tab selected](docs/send-desktop.png)

## Try it locally

Requires Node.js 22.13 or later and npm. From the repository root, run:

```sh
npm ci
npm run dev:local
```

Open [localhost:5173](http://localhost:5173) in two browsers. Select a file, choose **Create transfer**, and enter its code in the second browser under **Receive Files**. You can also copy a receive link. The local launcher starts Vite, Express, a disposable MongoDB process, and a loopback HTTP fixture that implements the four object operations used by the app. The first run may download a MongoDB binary. Local test data lasts for that session. The production server always uses the configured MongoDB and S3-compatible storage endpoint.

## What you can do

- Drag in a file, check its name, size, and format, and replace or remove it before uploading.
- Follow upload progress, copy the code or receive link, and see the time remaining.
- Look up a file before downloading it. Downloads retain the sanitized filename and show progress when the browser reports the response length.
- Cancel a transfer from the sender’s tab, including after a refresh. Starting a new transfer clears the preceding transfer’s owner controls from that tab. Its code continues to work until expiry.
- Use keyboard-operated tabs, paste formatted codes, and switch between light and dark themes.

<details>
<summary>Mobile receive screen in dark mode</summary>

<img src="docs/receive-mobile.png" width="300" alt="Mobile receive screen with six-digit code input and Find file button">

</details>

## Architecture

The React client uses Vite, TypeScript, Tailwind CSS, and Lucide icons. Express handles authorization, Zod validates inputs, Mongoose maintains transfer state in MongoDB Atlas, and the AWS SDK streams file bytes into and out of private Cloudflare R2 storage.

```mermaid
sequenceDiagram
  participant S as Sender
  participant A as Express on Render
  participant M as MongoDB Atlas
  participant R as Private R2 bucket
  participant B as Receiver
  S->>A: Reserve transfer with name, size and MIME type
  A->>M: Insert unique code, quota slot and owner hash
  A-->>S: Transfer ID and owner token
  S->>A: Upload bytes with owner token
  A->>R: Stream object under a random key
  S->>A: Complete transfer
  A->>R: Verify stored byte length
  A->>M: Activate code and start expiry clock
  A-->>S: Six-digit code and expiration
  B->>A: Look up code
  A-->>B: Available file metadata
  B->>A: Request download
  A->>M: Check status and expiry again
  R-->>A: File stream
  A-->>B: Attachment
```

Vercel serves the static client. File requests go straight to Render and bypass Vercel Functions. Relaying bytes through Express keeps R2 keys private and lets each download check current cancellation and expiry. It consumes Render bandwidth in both transfer directions. Express pipes the stream without buffering the full file or writing it to local disk. The browser assembles the download into a Blob before saving it.

### Transfer lifecycle

A pending reservation lasts ten minutes. One authorized PUT can claim it. Completion verifies the R2 object length and activates the code for 30 minutes by default. Retrying completion returns the same code and deadline. An interrupted supply of bytes retires the upload. Retrying from the UI creates a fresh reservation and resends the file.

Every lookup and download queries for an active, unexpired record. Cancellation retires the record immediately. A download authorized before cancellation or expiry can finish. Stored copies on the receiver’s device remain under the receiver’s control.

A sweep runs at startup and once per minute while the server is awake. It retires expired records, deletes their R2 objects, then removes their metadata. Failed deletions keep their quota slot and retry later. In-flight uploads have a five-minute timeout and a six-minute deletion grace period from the start of the write. MongoDB unique indexes cover both code and quota slot, and additional indexes cover expiration and cleanup. Cleanup owns metadata deletion so each object keeps its deletion record until storage confirms success.

## Run with Atlas and R2

Copy `server/.env.example` to `server/.env`, fill in private values, then run `npm run dev` from the root. Vite proxies `/api` to port 4000 for local development. For a separately hosted API set `VITE_API_BASE_URL` in the client environment before building.

| Variable | Location | Purpose or default |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Client | HTTPS API origin without `/api`. Empty uses same-origin requests. |
| `PORT` | Server | 4000 locally. Render supplies its listening port. |
| `CLIENT_ORIGIN` | Server | Exact frontend origin without a trailing slash. Local default is `http://localhost:5173`. |
| `MONGODB_URI` | Server | Atlas connection string including the app database and dedicated database user. |
| `R2_ENDPOINT` | Server | S3-compatible endpoint from the bucket dashboard, including scheme. |
| `R2_BUCKET` | Server | Private Standard storage bucket name. |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | Server | R2 S3 credentials scoped to object read/write in this bucket. |
| `TRANSFER_TTL_MINUTES` | Server | 30 from successful activation. |
| `MAX_FILE_BYTES` | Server | 50,000,000 bytes, displayed as 50 MB. Code permits configuration up to 100,000,000. |
| `STORAGE_BUDGET_BYTES` | Server | 1,000,000,000. One slot reserves the configured maximum file size. |
| `TRUST_PROXY_HOPS` | Server | 0 locally, 1 for the single trusted ingress hop in the Render blueprint. |
| `CLEANUP_TOKEN` | Server | Optional secret of at least 32 characters for the scheduled cleanup endpoint. |

## API

All routes use the `/api` prefix. Send JSON metadata with `Content-Type: application/json`. Sender-only routes require `Authorization: Bearer <ownerToken>`.

| Method and route | Request | Success |
| --- | --- | --- |
| `GET /health` | None | Database connection readiness |
| `GET /config` | None | Public size limit and TTL |
| `POST /transfers` | `{filename, size, mime}` | 201 with `id` and `ownerToken` |
| `PUT /transfers/:id/content` | Owner, binary body, exact Content-Length, `application/octet-stream` | 204 after storage accepts the upload |
| `POST /transfers/:id/complete` | Owner | `{code, expiresAt}` |
| `POST /transfers/lookup` | `{code}` as a six-digit string | `{filename, size, mime, expiresAt}` |
| `POST /transfers/download` | `{code}` | Binary attachment with Content-Length |
| `GET /transfers/code/:code` | Code in path | Same lookup metadata |
| `POST /transfers/code/:code/download` | Code in path | Same binary attachment |
| `DELETE /transfers/:id` | Owner | 204 after retirement |
| `POST /cleanup` | Scheduler bearer token | 204 after a sweep |

The browser uses the body-based code routes to keep codes out of infrastructure request paths. A receive link carries its code in the URL fragment. The client reads and clears the fragment on load. Manually using the path-based API can put the code in proxy access logs.

Errors have an `error` message. Invalid input returns 400, missing sender credentials 401, denied origins 403, unavailable transfers 404, a conflicting upload state 409, a missing upload length 411, oversize input 413, an unsupported upload content type 415, a rate limit 429, and unavailable capacity or dependencies 503.

## Security and operating limits

- A six-digit code is a short bearer secret. Anyone who knows or guesses an active code can download its file. HTTPS protects transport. The service can read uploaded bytes and provides no end-to-end encryption or malware scanning.
- Node’s cryptographic RNG generates codes, including leading zeroes. MongoDB rejects duplicates atomically. Reservations retry on collisions. Cancellation uses an independent 256-bit random token. MongoDB stores its SHA-256 hash, and the sender keeps the token in session storage.
- Default capacity is 20 concurrent reservations of up to 50 MB each. Pending, active, and cleanup-pending records share the same quota. A unique slot index enforces it across concurrent requests. The service caps the slot count at 1,000. This storage ceiling does not cap monthly usage charges.
- Each IP gets 12 new reservations and 20 combined code lookups/download attempts per ten minutes, with an additional ceiling of eight downloads per minute. The API has an overall transfer-route limit of 120 requests per IP per minute. IP counters live in one server process and reset on restart. A multi-instance deployment needs a shared rate-limit store. Distributed guessing and denial of service remain possible.
- Exact-origin CORS, a 4 KB JSON limit, a bounded upload lifetime, safe attachment headers, and private randomized object keys constrain anonymous input. Original filenames are reduced to a safe basename. MIME type is sender-supplied metadata. Files download as binary attachments with `nosniff`. The application logs generic service errors and collects no analytics.
- File access expires on the server clock. Physical deletion can lag during storage outages or while Render sleeps. R2 lifecycle rules provide a second deletion path. The storage budget can stay full until a sweep succeeds.

## Deployment

1. **Check the hosting plans.** Vercel Hobby covers personal projects. Render Free includes 750 instance hours per workspace per calendar month and spins down after 15 idle minutes. Outbound traffic consumes its bandwidth allowance. Atlas Free provides 512 MB for data and indexes. R2 Standard includes 10 GB-month, 1 million Class A operations, and 10 million Class B operations monthly. R2 activation uses a subscription checkout with a payment method, and excess usage is billable. Get the account owner’s approval before activation. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Render Free](https://render.com/docs/free) · [Atlas limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) · [R2 checkout](https://developers.cloudflare.com/r2/get-started/) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [Cloudflare billing policy](https://developers.cloudflare.com/billing/understand/billing-policy/)
2. **Configure storage and metadata.** Create an Atlas Free cluster and a database user with read/write access to the app database. Allow the Render service’s listed outbound IP ranges in Atlas. In an approved R2 subscription create a private Standard bucket. Keep its public development URL and custom domains disabled. Create an object read/write token limited to that bucket. Leave bucket browser CORS unset because the API owns all storage access. Set a lifecycle rule to delete the `transfers/` prefix after one day as a fallback with the default TTL. If increasing the TTL, extend that rule beyond the longest pending-plus-active lifetime. [R2 lifecycle behavior](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
3. **Deploy the API on Render.** Import this repository as a Blueprint using [render.yaml](render.yaml). It selects one Free web service and generates the cleanup token. Set the server variables from the table. Set `CLIENT_ORIGIN` to the exact final Vercel site origin, updating it after Vercel assigns the domain. Confirm `/api/health` returns 200. Verify the number of trusted proxy hops on the deployed ingress before relying on the per-IP limits.
4. **Deploy the frontend on Vercel.** Import this repository on a Hobby workspace. Set the root directory to `client` and enable access to files outside that directory for the workspace lockfile. Use the Vite preset, Node 22, and set `VITE_API_BASE_URL` to the Render HTTPS origin. Set `MONGOMS_DISABLE_POSTINSTALL=1` in the build environment to skip the test binary download. Deploy and align Render’s allowed origin with the assigned domain.
5. **Enable scheduled cleanup.** In GitHub Actions repository settings set the variable `SHARE_API_ORIGIN` to the Render HTTPS origin and the secret `SHARE_CLEANUP_TOKEN` to Render’s generated `CLEANUP_TOKEN`. The [hourly workflow](.github/workflows/cleanup.yml) calls the authenticated sweep and can also be dispatched manually. The job skips until the origin is configured. Scheduled runs can be delayed, and GitHub can disable them after inactivity in a public repository. Render cold starts add latency. [GitHub scheduled workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [Render Free behavior](https://render.com/docs/free)
6. **Verify the deployed path.** Upload a 50,000,000-byte file from one device, close the sender, download over another network, and compare SHA-256 digests. Check that an oversized file is rejected, cancellation blocks a second download, and an expired object disappears after the next sweep. R2’s single-PUT limit exceeds the default file limit. The actual Render ingress, timeout, and end-to-end throughput need verification on the selected service. [R2 limits](https://developers.cloudflare.com/r2/platform/limits/)

## Verification

```sh
npm run lint
npm run typecheck
npm test
npx playwright install chromium webkit
npm run test:browser
npm run build
```

The API suite runs actual Express routes and MongoDB unique indexes with a disposable object-storage fixture. It checks PDF, PNG, ZIP, text, and empty files, exact-byte integrity, 50 MB enforcement, expiry, cancellation, quotas, collisions, rate limits, interrupted uploads, cleanup retries, and error responses.

Playwright covers drag-and-drop, file replacement, formatted-code paste, sender refresh, keyboard navigation, both themes, mobile widths, and browser errors. One test closes the Chromium sender before downloading and hashing its ZIP in a separate WebKit browser. Both browsers run on the same host. Set `CAPTURE_SCREENSHOTS=1` to refresh the images in this README.

**Live demo:** https://share-files-seven.vercel.app

Production verification covered a browser upload and download with matching SHA-256 hashes, API cancellation, and the scheduled cleanup workflow. Physical-device and cross-network testing remain pending.
