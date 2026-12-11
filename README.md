# School Manager

A school website plus an office system where the routine work happens by itself on WhatsApp. It was built from the *Pioneers Parbhani School Website* reel.

| # | Module | What happens automatically |
|---|--------|----------------------------|
| 01 | **Admission** | A parent fills the online form → gets an application number (e.g. `SES-0142`) on WhatsApp. The office approves it and the student is enrolled with an admission number. |
| 02 | **Fees** | The office creates a fee for one or more classes → every student is billed. Reminders go on WhatsApp with a payment link 3 days before the due date, on the day and 3 days late (configurable). Once the fee is paid, the PDF receipt is sent by itself. |
| 03 | **Attendance** | The teacher taps the absent students on a phone → at 10:00 (configurable) each absent student's parent gets *“Aarav aaj school nahi aaya. Kripya school se sampark karein.”* If a class is marked after 10:00, the message goes at once. |
| 04 | **Result** | Teachers enter marks in a register-style grid. Publishing sends every parent the report card PDF and an online link. Parents can also look it up by admission number + date of birth. |
| 05 | **Notice** | Write the notice, press send: every parent (or one class) gets it, with live progress (“✓ Sent to 842 parents”). Siblings' parents get it once. |

There is also a public website (home, admission form, fee payment, results, notices), a staff panel (admin and teacher roles), a WhatsApp outbox with retry, CSV import of students, and settings.

## Run locally

```bash
npm install
npm run build
cp .env.example .env              # set ADMIN_PASSWORD
npm run seed:demo                 # optional: the demo school from the reel (182 students)
npm start                         # http://localhost:3000   staff panel: /admin
```

`npm run dev` runs Vite on :5173 with the API on :3000. `npm test` runs the backend tests.

Demo logins after `seed:demo`: `admin` / your `ADMIN_PASSWORD`, and `teacher` / `teacher-demo-1`.

## Going live for a school

1. **Settings** (in the panel): school name, city, address, phone, UPI ID, classes, sections, numbering prefixes, alert times.
2. **Students**: import the school's Excel sheet saved as CSV (columns `name, class, section, parent_mobile, dob, gender, roll_no, adm_no, parent_name, address`).
3. **WhatsApp** (Meta Cloud API):
   - Add the school's number to a WhatsApp Business account and get a permanent token and phone number id. Put them in `.env` as `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`.
   - Create the six **Utility** templates shown in *WhatsApp outbox → Meta templates*, with exactly those names and texts. `fee_receipt` and `result_published` need a **Document** header.
   - Until Meta approves them, `WHATSAPP_MODE=text` can be used to test with numbers that have messaged the school in the last 24 hours.
   - **Until the API is connected the system still works**: every message waits in *WhatsApp outbox → To send*, and one tap (“Send on WhatsApp” / “Send next”) opens WhatsApp on the office phone or computer with the message already typed in. PDFs go as links. The sidebar shows how many are waiting.
4. **Online payments** (optional): add the `RAZORPAY_*` keys and a webhook in Razorpay for `payment_link.paid`, pointing to `https://<site>/api/webhooks/razorpay`. Without Razorpay, parents scan the school's UPI QR and the office presses *Mark paid*; the receipt goes out the same way.
5. `BASE_URL` must be the public https address, because WhatsApp messages link to it and Meta fetches the PDFs from it.

## Deploy (same pattern as the other apps on the VPS)

```bash
deploy/deploy.sh <slug> <domain> <port>      # e.g. deploy/deploy.sh sunrise school.pioneersdma.in 8795
```

It copies the source to `/opt/school-<slug>`, creates `.env` with a generated admin password (printed once), builds on the server, adds a Caddy site (with a backup and a validate before the reload) and checks `/healthz`. Re-running it updates the code and backs up the database first. With no DNS record yet, use `<slug>-187-127-190-28.sslip.io` as the domain.

The container listens on `127.0.0.1:8795` and joins the `pdma-crm_default` network so Caddy can proxy the school's domain to `school:8795`. Data lives in the `school-data` volume (`/data/school.sqlite`). Back it up with `sqlite3 /data/school.sqlite "VACUUM INTO '/data/backup-$(date +%F).sqlite'"`. One container per school: change the service name, port and volume for each.

## Layout

- `server/`: Express API, SQLite (`node:sqlite`), WhatsApp queue and worker, PDFs, Razorpay
  - `services.js`: all the school rules (admission, fees, attendance, result, notice)
  - `messages.js`: message templates + queue with retries; `scheduler.js`: 10:00 alerts, daily fee reminders
- `src/site/`: public website; `src/admin/`: staff panel
- `tests/system.test.js`: end-to-end tests of every module
