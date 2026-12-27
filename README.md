# KalPulse

A private calorie and weight tracker for two people, installed on an iPhone from Safari. What it does and why is in [SPEC.md](SPEC.md).

## Set up

You need Node 22 or later.

```
npm install
cp .env.example .env     # then fill it in
npm run db:migrate       # creates or updates the tables
npm run dev              # app on port 5173, API on port 8787
```

`npm run dev -- --local` uses a throwaway database on this PC instead of `DATABASE_URL`.

| Variable | What it is | Without it |
|---|---|---|
| `DATABASE_URL` | CockroachDB Cloud connection string, from **Connect** on the cluster page | Nothing works |
| `ANTHROPIC_API_KEY` | Key from the Claude Console. Set a monthly spend limit there too | Meals can only be entered by hand |
| `AI_MODEL` | Model ID | `claude-haiku-5-5` |
| `AI_DAILY_LIMIT` | AI estimates per person per day | 30 |
| `BLOB_STORE_ID` | Set by Vercel when you connect a **private** Blob store. Do not type it yourself | No photos when deployed. On a PC they go to `.data/photos` |
| `BLOB_READ_WRITE_TOKEN` | Only for backup and restore of live photos from a PC. Leave it out of Vercel | Nothing changes on the live site |
| `CRON_SECRET` | Any long random text. Vercel sends it to the daily clean-up | Abandoned drafts are hidden but not deleted |

For branded, packaged and restaurant food the AI also searches the web. That costs about one cent per search, on top of tokens, and must be allowed in the Anthropic Console. Without it, estimates still work but know less about packs.

## Deploy on Vercel

1. Import the repository in Vercel. The settings come from `vercel.json`. Functions run in Mumbai (`bom1`).
2. Under **Storage**, create a Blob store with **private** access and connect it. A store cannot be made private later.
3. Under **Settings > Environment Variables**, add the variables above.
4. Deploy, open the site and create both accounts. **Do this straight away:** registration is open to anyone until two accounts exist, then the server closes it.
5. On each iPhone, open the site in Safari, tap **Share > Add to Home Screen**, and log in from the new icon.

## Commands

| Command | What it does |
|---|---|
| `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` | The checks |
| `npm run smoke-db` | Runs the app against the real database, then undoes everything |
| `npm run check-db` | Lists the tables. Read only |
| `npm run reset-password` | Sets a new password and signs that person out everywhere |
| `npm run import-indb` | Loads Indian foods from `data/indb/INDB.xlsx`. Safe to run again |
| `npm run eval -- <model> <model>` | Compares AI models on weighed meals. Uses paid API calls |
| `npm run backup`, `npm run restore -- <folder>` | See below |

## Backup and restore

`npm run backup` copies every table and photo into `data/backups/<date>`. It needs `DATABASE_URL`, and `BLOB_READ_WRITE_TOKEN` for photos. The folder holds private data and is ignored by git.

To restore, point `DATABASE_URL` at an **empty** database and run `npm run restore -- data/backups/<date>`. It refuses a database that already has accounts. Everyone logs in again afterwards.

CockroachDB Cloud also keeps [its own backups](https://www.cockroachlabs.com/docs/cockroachcloud/managed-backups-basic).

## Food data

The food table comes from the Indian Nutrient Databank (INDB, November 2024). Its authors state no licence, so the file is not in this repository. Download `INDB.xlsx` from [their GitHub page](https://github.com/lindsayjaacks/Indian-Nutrient-Databank-INDB-) into `data/indb/`. Rows whose numbers cannot be right are left out.

## Compare AI models

Put JPEG photos in `eval/photos/` with a `meals.csv`:

```
filename,description,true_kcal
dal-rice.jpg,"1 katori dal, 1 bowl rice",420
```
