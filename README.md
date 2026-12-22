# TNT Releases

Phone-first floor board for **TNT Music Edmonds**. Staff track a release from the moment it is on the radar until it has been advertised.

**Watch → In cart → Ordered → ETA / In transit → Received → On shelf → Advertised**

Each card stores title, artist, distributor (Alliance, URP, or Sub Pop), format, street date, order date, ETA, qty ordered, status, an optional extra month in New Releases, notes, and created/updated timestamps. Change the status from the dropdown on the card, or tap the card to move its stage. Filter by status or distributor, or use the purple **Ready to advertise** filter (On shelf only).

**On shelf** means the title is ready to advertise. **Advertised** means it has already been advertised, so it does not need another ad. Rows saved as the older label Advertise are left as-is in the database. The board shows them as Advertised, and the Advertised filter includes them.

A title stays in the New Releases bins until three months after its street date, then it moves to the regular bins. The card shows that date. It is highlighted when the date is within two weeks, and marked to move when the date has arrived or passed. Titles with no street date show a quiet "No street date" line. From Edit, or from the card when the date is close, staff can keep a title in New Releases for one extra month.

**In cart** means the title is in a distributor cart and the order is not placed yet. The distributor already on the card is that cart: Alliance or URP. Moving a title to In cart does not record an order date.

Moving a title to **Ordered** records today's date in Pacific time (America/Los_Angeles). The date stays on the card through ETA, Received, and the later stages. Staff can change it or clear it from Edit, or set it before the status changes. Titles that were already Ordered or further along before this field existed keep a blank date until someone sets one.

## On order

**New releases** stays the floor board staff already use. Reorders are not on it, and they are not part of the New Releases bins or the move-to-bins date.

**On order** is the second tab (`/?tab=on-order`). It is the ledger of catalog reorders from Alliance, URP, and Sub Pop. Open shows rows still in Ordered or ETA / In transit. All shows every reorder, including ones that have been received. The status dropdown on the card works the same way. A barcode, the distributor's order reference, and a unit cost can be saved from Edit. A barcode also shows on a New releases card once one is saved there. Existing cards with no barcode look the same as before.

## Orders

**Orders** is the third tab (`/?tab=orders`). It tracks whole distributor orders: vendor, order number, total, order date, ETA, ship-to (store or home), tracking number, invoice printed, and whether the order itself has been received. Alliance, URP, and Sub Pop are quick picks. Other vendors can be typed in.

The default view is **Open**, so received orders stay saved without crowding the active list. **Received** and **All** are one tap away. Filter by vendor or ship-to, or search vendor, order number, tracking number, and notes.

Each card has one-tap toggles for **Invoice printed** and **Order received**. Marking a whole order received does not change any title's stage on New releases or On order. Titles whose distributor and order reference match the vendor and order number show on the order as linked titles.

A vendor plus a non-empty order number can be saved only once, compared without regard to case or extra space. Orders with a blank order number can repeat.

## Deploy on Railway from GitHub

The app is set up for [Railway](https://railway.com) to build with the included `Dockerfile` (Node 22). Nixpacks also works if you switch the builder; see `nixpacks.toml`.

1. Sign in at [railway.com](https://railway.com) and choose **New Project**.
2. Choose **Deploy from GitHub repo**.
3. Select **dragongirl322/tnt-releases**, branch **main**.
4. Railway reads `railway.json` and builds the Dockerfile. The service listens on `PORT`.
5. In the same project, choose **Add** → **Database** → **PostgreSQL**.
6. Open the app service → **Variables** → **Add variable reference** and set:

   `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`

   Use the Postgres service name Railway actually shows if it is not `Postgres`.
7. Optional: add `STORE_PIN` (a shared code for the store iPad). Leave it unset for an open board.
8. Optional: add `SYNC_TOKEN` (a long random secret) to allow `POST /api/releases/upsert`. Leave it unset to keep that route closed. Do not put the token in the repo.
9. Open the app service → **Settings** → **Networking** → **Generate domain**.
10. Wait until the deploy is healthy (`/api/health` returns `{"ok":true,"db":"postgres"}`), then open the domain on a phone.

Redeploys keep the board because Postgres stores the rows. The five sample releases are inserted only the first time the database is empty.

### Without Postgres

If `DATABASE_URL` is unset, the app uses a SQLite file at `SQLITE_PATH` (default `./data/tnt.sqlite`, or `/data/tnt.sqlite` in the Docker image). That file is wiped when the container is replaced. For the shop, use Postgres. For a SQLite deploy, add a Railway volume mounted at `/data`.

## Store PIN

Set `STORE_PIN` on the service to require a shared PIN before the board loads. The PIN is checked on the server. A matching login sets an httpOnly cookie for 14 days (marked `Secure` when Railway forwards HTTPS). Use **Lock** on the board to clear it. There is no per-person account. Leave `STORE_PIN` empty to skip the gate.

Wrong PIN attempts are limited to 8 tries per 10 minutes per IP.

## Local development

Node.js **22.13 or newer** (built-in SQLite). No database install is required.

```bash
npm install
npm test
npm run build
npm start
```

Open http://localhost:3000. `npm run dev` starts the Next.js dev server.

Copy `.env.example` to `.env.local` if you want a PIN or a Postgres URL locally:

```bash
DATABASE_URL=postgres://localhost:5432/tnt_releases
STORE_PIN=2468
SYNC_TOKEN=
```

`DATABASE_URL` must start with `postgres://` or `postgresql://`. Anything else, including an empty value, uses SQLite.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness. Reports `sqlite` or `postgres`. |
| GET | `/api/session` | Whether a PIN is required and whether this browser is unlocked. |
| POST | `/api/auth` | `{ "pin": "..." }` unlocks the board. |
| DELETE | `/api/auth` | Locks the board. |
| GET | `/api/releases` | New releases only. Optional `status`, `distributor`, and `ready=1`. |
| GET | `/api/releases?onOrder=1` | Open distributor lines: new releases and reorders in Ordered or ETA / In transit. |
| GET | `/api/releases?kind=reorder` | Reorders only. Used by the On order tab. |
| POST | `/api/releases` | Add a release. Omit `kind` and it is a new release. |
| POST | `/api/releases/upsert` | Create or update an order line. Requires `SYNC_TOKEN`. |
| PATCH | `/api/releases/:id` | Edit fields or move the stage. |
| DELETE | `/api/releases/:id` | Remove a release. |
| GET | `/api/orders` | Whole distributor orders, including linked titles. |
| POST | `/api/orders` | Add a whole order. |
| PATCH | `/api/orders/:id` | Edit a whole order, including invoice printed and received. |

Each release includes `orderDate` (`YYYY-MM-DD`, or `""` when unset). PATCH and POST accept that field. A blank `orderDate` clears it. Moving a title to `Ordered` without sending `orderDate` records today's Pacific date. Sending `orderDate` always wins. Later stage changes leave the saved date in place.

`status` is `Watch`, `In cart`, `Ordered`, `ETA / In transit`, `Received`, `On shelf`, or `Advertised`. POST and PATCH still accept `Advertise` and store that exact value. `GET /api/releases?status=Advertise` and `?status=Advertised` both return rows stored as either label. `ready=1` is On shelf only. Received, Advertised, and rows still stored as Advertise are left out. `In cart` does not fill `orderDate`.

`extraMonth` is an optional boolean. `true` makes the move-to-bins date the street date plus 4 months instead of 3. Omitting it on PATCH leaves the saved value. New titles default to `false`.

When `STORE_PIN` is set, release routes and order routes return 401 until the session cookie is present or the request sends a matching `X-Store-Pin` header. Vinyl Scout sends `RELEASES_STORE_PIN` as that header. A wrong header uses the same try limit as the login form. The iPad login and the cookie are unchanged.

`GET /api/releases` and `GET /api/releases?ready=1` return the same rows they did before. Reorders are left out. Each release also has `kind` (`new release` or `reorder`), `barcode` (digits, or `""`), `orderRef` (the distributor's order reference, or `""`), and `unitCost` (a dollar string like `"8.45"`, or `""`). Older rows are `new release` with those three strings empty. Existing fields are unchanged. Whole orders live on `/api/orders` and do not change those lists.

Each order includes `vendor`, `orderNumber`, `total` (a dollar string like `"248.50"`, or `""`), `orderDate`, `eta`, `shipTo` (`store` or `home`), `trackingNumber`, `invoicePrinted`, `received`, `receivedAt` (an ISO timestamp, or `""`), `notes`, `linkedCount`, and `linkedTitles`. `receivedAt` is set when `received` is turned on and cleared when it is turned off. Marking an order received does not change title stages.

`kind=all` returns both kinds. Any other list, including `status` and `ready=1`, stays on new releases unless `onOrder=1` is set.

### Open on-order feed

`GET /api/releases?onOrder=1` is the list Vinyl Scout can use to subtract copies that are still coming. It includes:

- new releases whose status is `Ordered` or `ETA / In transit`
- reorders in those same two statuses

Watch, In cart, Received, On shelf, and Advertised are left out. The response is the usual `{ "releases": [ ... ] }` list, so each row has `qtyOrdered`, `eta`, `orderDate`, `barcode`, `artist`, `title`, `distributor`, `kind`, `orderRef`, and `unitCost`. `distributor` still filters the list. `onOrder=1` ignores `status` and `ready`. The same PIN header or session cookie applies. This route does not use `SYNC_TOKEN`.

### Order sync

`POST /api/releases/upsert` creates or updates one distributor line. Send `Authorization: Bearer <SYNC_TOKEN>` or `X-Sync-Token`. The store PIN is not accepted here. If `SYNC_TOKEN` is unset the route returns 503. A wrong token returns 401, and eight wrong tries in ten minutes return 429.

The line is matched on distributor + order reference + barcode. When the line has no barcode, the title is the last part of the key, compared without regard to case. Sending the same line again updates that row instead of adding another. A second barcode on the same order reference is a separate row.

```bash
curl -s -X POST "$BASE/api/releases/upsert" \
  -H "Authorization: Bearer $SYNC_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "distributor": "Alliance",
    "orderRef": "A-10442",
    "barcode": "012345678905",
    "artist": "Kite Club",
    "title": "Signal Fire",
    "qtyOrdered": 2,
    "unitCost": "8.45",
    "orderDate": "2026-12-01",
    "eta": "2026-12-18"
  }'
```

On create, omitted `kind` is `reorder`, so the row stays off New releases. Send `"kind": "new release"` to file a street-date title on the main board. Omitted `status` is `Ordered`. Omitted `format` is `LP`. `artist`, `title`, `distributor`, `orderRef`, and `qtyOrdered` are required for a new line, and either a barcode or a title has to be present (title always is, for a new card). `upc` is accepted as `barcode`, and `orderReference` as `orderRef`.

On update, only the fields you send are changed. Leave `status` out to keep a stage the floor already moved, such as Received. Leave `kind` out to keep the row on the board it is already on.

A batch is either a JSON array or `{ "orders": [ ... ] }`, up to 200 lines. The response is `{ "results": [ { "ok": true, "action": "created", "release": {} } ] }`, and a bad line is `{ "ok": false, "error": "..." }` while the others still save. One object returns `{ "action": "created" | "updated", "release": {} }` with 201 for a new row and 200 for an update.

A repeated distributor, order reference, and barcode (or title, when there is no barcode) from the floor form returns 409.
