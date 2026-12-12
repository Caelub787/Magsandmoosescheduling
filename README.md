# ReedScheduling

A friendly scheduling app for small teams. Works on phones and computers, and can be installed like a regular app.

**What it does**

* Owners set up their business, roles (Cashier, Cook, etc.) and shift templates (like "Opening 7am to 3pm")
* Add a template to one or many people for any days and dates in a couple taps
* Invite employees by email. They click the link, pick a password, and they're in
* Build the week, then hit **Publish**. Everyone gets their own schedule by email
* Change something after publishing? Your team keeps seeing the old version until you hit **Publish** again, and you choose whether to email the people affected
* Employees set their availability (times they can't work, shifts they'd like, repeating every week or just once), the hours they want each week, notes, and time off requests
* While building the schedule you see everyone's availability right in the grid. Shifts that clash get a red flag, but you can always add them anyway
* **Open shifts** sit at the top of the schedule: every template shift nobody has yet. Tap one to pick someone (free people first), or drag it onto a person. Any shift can be dragged to another person or day, or back to Open shifts
* **Fill the week** hands out the open shifts. It never gives anyone a shift they can't work, covers as many shifts as possible, and only then goes by priority people, shifts people like, roles and hours wanted. Shifts nobody can take stay open unless you turn on "Fill shifts nobody is free for"
* **Priority people** on a template get first pick of that shift when filling the week
* Optional reminder emails 12 or 24 hours before each shift
* Employees see their next shift, their week, and who's working with them
* Calendar sync so shifts show up in Google Calendar, Apple Calendar or Outlook
* **iPhone and Android apps** (in `mobile/`) with push notifications for new schedules, changes, time off answers and shift reminders
* **Plans:** anyone can sign up and start a business with a 3 day free trial. After that the owner picks a plan by team size ($25, $40, $75 or $150 a month, 5% off yearly). Plans are bought in the app through Apple or Google Play. The site admin can make any business free

**Getting it on the App Store and Google Play:** see [APP_STORE_GUIDE.md](APP_STORE_GUIDE.md) for every step.

Everything below is free.

---

## Step 1: Database (Neon)

1. Go to **neon.tech** and sign up (free).
2. Create a project. Any name and region is fine (pick the region closest to you).
3. On the project dashboard click **Connect**, and copy the connection string. It looks like
   `postgresql://neondb_owner:abc123@ep-something.us-east-2.aws.neon.tech/neondb?sslmode=require`
4. Save it somewhere for Step 3. The app creates all its tables on its own the first time it starts.

## Step 2: Email (Brevo)

Brevo's free plan sends **300 emails a day** and you don't need to own a website domain.

1. Go to **brevo.com** and sign up (free).
2. Add a sender: go to **Senders, Domains & Dedicated IPs** then **Senders**, add the email address you want emails to come from, and click the confirmation link they send you.
3. Make an API key: go to **SMTP & API** then the **API Keys** tab, click **Generate a new API key**, and copy it (it starts with `xkeysib-`).
4. Save the key and your sender email for Step 3.

> Tip: emails from a Gmail or Yahoo address can land in spam at first. Ask your team to check spam and mark it "Not spam" once. If you own a domain, verifying it in Brevo helps a lot.

> Why not regular Gmail SMTP? Render's free plan blocks the ports normal email uses, so the app sends through Brevo's web API instead, which isn't blocked.

## Step 3: Put it online (Render)

1. Push this code to your GitHub repo (already done if you're reading this on GitHub).
2. Go to **render.com**, sign up with GitHub.
3. Click **New** then **Blueprint**, and pick this repo. Render reads `render.yaml` and sets everything up.
4. It will ask for four values:
   * `DATABASE_URL`: the Neon connection string from Step 1
   * `BREVO_API_KEY`: the key from Step 2
   * `EMAIL_FROM`: the sender from Step 2, written like `ReedScheduling <you@gmail.com>`
   * `ADMIN_EMAIL` (optional): the site owner's account is already built in as admin. Use this to add more admin accounts. Admins get a **Site admin** page where you approve who can set up a business. Nobody else can start a business without your approval (people joining a team by invite don't need it)
5. Click **Apply**. The first deploy takes a few minutes.
6. Open the link Render gives you (something like `https://reedscheduling.onrender.com`), sign up, and follow the setup screens.

**Heads up about the free plan:** Render puts free apps to sleep after 15 minutes with no visitors. The next visit takes about 30 to 60 seconds to wake it up (the app shows a "Waking things up" screen). After that it's quick. A paid Render plan ($7/month) keeps it awake if that ever bugs you.

### Optional settings

Add these in Render under your service's **Environment** tab:

| Name | What it does |
| --- | --- |
| `APP_NAME` | Renames the app everywhere, including emails. Default is "ReedScheduling" |
| `RESEND_API_KEY` | Use Resend instead of Brevo (needs your own domain) |
| `APP_URL` | Your own web address if you connect a custom domain |
| `SUPPORT_EMAIL` | Shown on the Privacy, Terms, Support and Delete account pages (Apple and Google need a way to reach you) |
| `REVENUECAT_APPLE_KEY` | Payments in the iPhone app (the public key that starts with `appl_`) |
| `REVENUECAT_GOOGLE_KEY` | Payments in the Android app (the public key that starts with `goog_`) |
| `REVENUECAT_SECRET_KEY` | Lets the server check payments from both stores |
| `REVENUECAT_WEBHOOK_AUTH` | A password you make up, also typed into RevenueCat's webhook settings |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY` | iPhone push notifications (`APNS_KEY` is the whole text of the .p8 file) |
| `FIREBASE_SERVICE_ACCOUNT` | Android push notifications (the whole text of the Firebase service account .json file) |
| `APP_STORE_URL`, `PLAY_STORE_URL` | Links to the app in each store, so people who open the link in a browser get download buttons |

[APP_STORE_GUIDE.md](APP_STORE_GUIDE.md) walks through getting each of these.

If no email key is set, the app still works. Invites show a link you can copy and text to people instead.

## Keeping it awake for reminder emails

Render's free plan falls asleep after 15 minutes with nobody using it, and a sleeping app can't send shift reminders. The fix is free:

1. Sign up at **uptimerobot.com** (free).
2. Add a new monitor: type **HTTP(s)**, URL `https://YOUR-APP.onrender.com/healthz`, every **5 minutes**.

That keeps the app awake (it also makes it open faster for everyone). One app running all month fits inside Render's free hours.

## Getting the app

People use ReedScheduling through the iPhone and Android apps (see [APP_STORE_GUIDE.md](APP_STORE_GUIDE.md)). The apps load this server, so whenever you deploy a change, both apps pick it up the next time they're opened. No new store review needed unless the `mobile/` folder changes.

## How the schedule works

1. **Templates:** make your common shifts once (Templates page)
2. **Fill the week:** tap a day to add a shift, use **Add to people** on a template to fill lots of days at once, or **Copy last week** from the ••• menu
3. **Publish:** your team can't see a week until you publish it. Publishing emails everyone their shifts
4. **Changes:** edits after publishing stay hidden until you publish again. Then pick **Publish and email** (only people whose shifts changed) or **Don’t send emails**. **Undo changes** puts the week back the way your team sees it

People who sign up on their own with the same email their manager invited get added to the team automatically.

## Running it on your own computer (optional)

You need Node.js 20 or newer.

```bash
npm install
cp .env.example .env    # then fill in DATABASE_URL (and email settings if you want)
npm run dev
```

Then open http://localhost:3000

## What's inside

* `server/` the backend (Node + Express + Postgres)
  * `api.js` all the app's data routes
  * `email.js` email sending and the email designs
  * `schema.sql` the database tables
  * `billing.js` plans, the free trial, and Apple and Google Play payments (through RevenueCat)
  * `push.js` iPhone and Android push notifications
  * `legal.js` the Privacy, Terms and Support pages
* `public/` the app people see (plain JavaScript, no build step)
  * `js/views/` one file per page
  * `css/app.css` all the styling
  * `sw.js` makes it installable and work offline
  * `js/native.js` the parts that only run in the phone apps
* `mobile/` the iPhone and Android apps (Capacitor). They open the live server and add notifications and store payments
  * `store/` ready made screenshots and Google Play images
* `.github/workflows/ios.yml` builds the iPhone app in the cloud and sends it to TestFlight
* `.github/workflows/android.yml` builds the Android app in the cloud for Google Play
