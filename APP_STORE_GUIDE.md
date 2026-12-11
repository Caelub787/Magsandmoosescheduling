# Getting ReedScheduling on the App Store

Everything you need, in the order to do it. Some steps wait on Apple, so start those first (they're marked **Start now**).

---

## How long does it take?

| Step | Usual wait |
| --- | --- |
| Apple's Paid Apps agreement (needed to sell subscriptions) | A few hours to 2 days after you fill in tax and bank info |
| Building the app (GitHub does it for you) | About 15 to 25 minutes |
| Apple processing a new build before it shows in TestFlight | 10 to 30 minutes |
| TestFlight for you and your own team (internal testers) | Right away once processed, no review |
| TestFlight for outside testers | Quick Apple check, usually under a day |
| **App Store review** | **Usually 24 to 48 hours.** Most apps get an answer within a day |
| If they reject something | You fix it and resubmit, usually another day |

**Realistic total: about 3 to 7 days** if you do the steps below quickly and nothing gets rejected. If it's truly urgent you can ask Apple for an expedited review (in App Store Connect, the Contact Us page, "Request an expedited app review"). They only give these now and then, so save it for when you really need it.

---

## What I built

* **The iPhone app** (`mobile/` folder). It opens your live site inside a real app, so every change you push to GitHub shows up in the app right away, no new app review needed. On top of that it adds:
  * **Push notifications** for: a new schedule posted, your shifts changed, time off asked for (to managers), time off answered, and shift reminders.
  * **Paying through Apple** for plans.
  * An "offline" screen if the phone has no internet.
* **Plans and a 3 day free trial.** Anyone can sign up and set up a business now, no approval needed. After 3 days the owner picks a plan:

  | Plan | Team size | Monthly | Yearly (5% off) |
  | --- | --- | --- | --- |
  | Small team | up to 49 | $25 | $285 |
  | Growing team | 50 to 99 | $40 | $456 |
  | Large team | 100 to 999 | $75 | $855 |
  | Huge team | 1,000+ | $150 | $1,710 |

  If the trial ends without a plan, the schedule locks (nothing is deleted) and the owner sees the plans. Everyone else sees "ask the owner to pick a plan." If a team grows past its plan, adding more people asks the owner to switch to a bigger plan.
* **Two ways to pay:** by card on the website (Stripe) or through Apple in the iPhone app. Either one unlocks the business everywhere.
* **Site admin page:** shows every business and its plan, a **Free** switch to let any business use it for free, and a **14 days** button to stretch a trial. **Your own businesses are always free.**
* **Privacy, Terms and Support pages** at `/privacy`, `/terms` and `/support` (Apple requires these).
* **Delete my account** in Settings (Apple requires this too).
* **App Store screenshots** already made, in `mobile/store/screenshots/`.

**Heads up:** businesses that already existed got their 3 day trial starting the moment this update went live. If any of those are friends or people you want to keep free, flip on **Free** for them in Site admin.

---

## About Apple's cut (and what I set up)

* Apple takes **15%** of subscriptions if you join the **App Store Small Business Program** (for anyone making under $1 million a year). Without it, they take 30% for the first year of each subscription. **Sign up for it** (step 2). It's free.
* On the **website** you keep your exact prices, minus Stripe's fee (about 2.9% + 30¢).
* In the **iPhone app** I suggest setting Apple's prices a bit higher so you take home about the same money after Apple's 15%. Apple allows this.

  | Plan | Monthly in the app | You keep | Yearly in the app | You keep |
  | --- | --- | --- | --- | --- |
  | Small team | $29.99 | about $25.49 | $334.99 | about $284.74 |
  | Growing team | $46.99 | about $39.94 | $535.99 | about $455.59 |
  | Large team | $87.99 | about $74.79 | about $1,006 | about $855 |
  | Huge team | $175.99 | about $149.59 | about $2,012 | about $1,710 |

  Pick the closest price Apple offers. If you'd rather keep the same price everywhere and just eat the 15%, that's fine too: set Apple's prices to $24.99, $39.99, and so on.
* Someone who pays on the website can sign into the iPhone app and use everything with no extra charge. Apple allows that as long as the same plans can also be bought in the app, which they can.
* Rule to remember: **the iPhone app never shows website prices or links to pay on the website.** I already built it that way. Don't add any, or Apple will reject the app.

---

## Step 1: Upgrade Render (do this first)

On Render's free plan the site falls asleep and takes up to a minute to wake up. If Apple's reviewer opens the app and stares at a blank screen for a minute, **they will reject it**. Paying customers shouldn't wait either.

1. Go to dashboard.render.com and open your **reedscheduling** service.
2. **Settings** > **Instance Type** > pick **Starter** ($7 a month).

---

## Step 2: App Store Connect setup (**Start now**)

Go to **appstoreconnect.apple.com**.

**a) Agreements, tax and banking**
1. Click **Business** (or **Agreements, Tax, and Banking**).
2. Accept the **Paid Apps** agreement, then fill in your **bank account** and **tax forms**.
3. Wait until it says **Active**. Subscriptions won't work, even for testing, until it does.

**b) Small Business Program**
1. Go to developer.apple.com/app-store/small-business-program and click **Enroll**.

**c) Make the app's ID**
1. Go to developer.apple.com > **Account** > **Certificates, IDs & Profiles** > **Identifiers** > the blue **+**.
2. Pick **App IDs** > **App**.
3. Description: `ReedScheduling`. Bundle ID: **Explicit**, `com.reedscheduling.app`
4. Under Capabilities, check **Push Notifications** (In App Purchase is already on). Click **Continue** and **Register**.

**d) Make the app in App Store Connect**
1. **Apps** > blue **+** > **New App**.
2. Platform **iOS**, Name `ReedScheduling` (if it's taken, try `ReedScheduling: Team Shifts`), Language English (U.S.), Bundle ID `com.reedscheduling.app`, SKU `reedscheduling1`, User Access **Full Access**.

---

## Step 3: The keys

You'll make three keys from Apple. **Never paste a key into a chat or a GitHub file.** They only go into GitHub's secret settings and Render's environment settings.

**a) App Store Connect API key** (lets GitHub build and upload the app for you)
1. App Store Connect > **Users and Access** > **Integrations** > **App Store Connect API** > **Team Keys** > **+**.
2. Name it `GitHub`, Access: **Admin**. (It needs Admin so it can handle the signing certificates for you.)
3. Download the `.p8` file (you can only download it once, keep it safe). Write down the **Key ID** and the **Issuer ID** shown at the top of the page.

**b) Push notification key**
1. developer.apple.com > **Certificates, IDs & Profiles** > **Keys** > **+**.
2. Name `Push`, check **Apple Push Notifications service (APNs)**, then Configure > choose **Sandbox & Production**. Save, **Continue**, **Register**.
3. Download the `.p8` file and write down the **Key ID**.

**c) In App Purchase key** (for RevenueCat, step 5)
1. App Store Connect > **Users and Access** > **Integrations** > **In-App Purchase** > **+**.
2. Name it `RevenueCat`, download the `.p8` file and write down the **Key ID**.

Your **Team ID** is at developer.apple.com > **Account** > **Membership details**.

---

## Step 4: Subscriptions in App Store Connect

1. Open your app > **Monetization** > **Subscriptions** > under Subscription Groups click **Create**. Name it `Plans`.
2. In the group, make these 8 subscriptions. **Product IDs must match exactly**:

   | Reference name | Product ID | Duration |
   | --- | --- | --- |
   | Huge team yearly | `rs.huge.yearly` | 1 year |
   | Huge team monthly | `rs.huge.monthly` | 1 month |
   | Large team yearly | `rs.large.yearly` | 1 year |
   | Large team monthly | `rs.large.monthly` | 1 month |
   | Growing team yearly | `rs.medium.yearly` | 1 year |
   | Growing team monthly | `rs.medium.monthly` | 1 month |
   | Small team yearly | `rs.small.yearly` | 1 year |
   | Small team monthly | `rs.small.monthly` | 1 month |

3. Make them in the order above. Apple ranks them top to bottom as level 1, 2, 3... (biggest plan first). That's how Apple knows switching to a bigger plan is an upgrade. If the order comes out different, drag them into this order on the group page.
4. For each one:
   * **Subscription Prices:** pick the price (see the table in "About Apple's cut").
   * **Localization** (English): Display name like `Small team, monthly`. Description like `Up to 49 people, billed monthly`.
   * **Review Information:** a screenshot of the Plan and billing screen (take one on your phone in TestFlight, step 8) and a note like `Unlocks scheduling for one business with up to 49 people.`
   * Don't add a free trial offer here. The app already gives every business its own 3 day trial.
5. On the group page, add a group **Localization**: Display name `ReedScheduling Plans`.

---

## Step 5: RevenueCat (keeps track of iPhone payments, free until you make $2,500 a month)

1. Sign up at **revenuecat.com** and make a new **Project** called `ReedScheduling`.
2. **Apps** > **+ New** > **App Store**. Name `ReedScheduling iOS`, Bundle ID `com.reedscheduling.app`.
3. In that app's settings, upload the **In App Purchase key** `.p8` from step 3c with its Key ID and your Issuer ID.
4. RevenueCat shows an **App Store Server Notifications URL**. Copy it into App Store Connect > your app > **App Information** > **App Store Server Notifications** (both Production and Sandbox, Version 2).
5. **Product catalog** > **Products** > **Import** the 8 products. Then make an **Entitlement** called `pro` and attach all 8.
6. **API keys:** copy the **Public app specific key** (starts with `appl_`). Then make a **Secret API key** (version **V1**) and copy it.
7. **Integrations** > **Webhooks** > **Add**:
   * URL: `https://reedscheduling.onrender.com/api/revenuecat/webhook`
   * Authorization header: make up a long random password (like 30 random letters and numbers). You'll put the same thing in Render.

---

## Step 6: Stripe (card payments on the website)

1. Sign up at **stripe.com** and finish activating your account (business info and bank).
2. **Developers** > **API keys** > copy the **Secret key** (starts with `sk_live_`).
   * Want to test first? Turn on **Test mode** and use the `sk_test_` key, then pay with card `4242 4242 4242 4242`, any future date, any CVC. Switch to the live key when you're done.
3. **Developers** > **Webhooks** > **Add endpoint**:
   * URL: `https://reedscheduling.onrender.com/api/stripe/webhook`
   * Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`
   * Copy the **Signing secret** (starts with `whsec_`).
4. **Settings** > **Billing** > **Customer portal**: turn on letting customers update payment methods, see invoices and cancel. Click **Save**. (This is the "Change card, receipts or cancel" button.)

You don't need to make any products or prices in Stripe. The app makes them the first time someone picks a plan.

---

## Step 7: Put the keys in Render and GitHub

**Render** (your service > **Environment** > **Add Environment Variable**), then **Save Changes** (it restarts by itself):

| Name | Value |
| --- | --- |
| `SUPPORT_EMAIL` | the email you want customers and Apple to use |
| `STRIPE_SECRET_KEY` | from step 6.2 |
| `STRIPE_WEBHOOK_SECRET` | from step 6.3 |
| `REVENUECAT_APPLE_KEY` | the `appl_` key from step 5.6 |
| `REVENUECAT_SECRET_KEY` | the secret key from step 5.6 |
| `REVENUECAT_WEBHOOK_AUTH` | the password you made up in step 5.7 |
| `APNS_KEY_ID` | the push key's Key ID (step 3b) |
| `APNS_TEAM_ID` | your Team ID |
| `APNS_KEY` | open the push `.p8` file in a text editor and paste all of it, including the BEGIN and END lines |

Then open **Site admin** in the app. The **What's connected** box should show check marks.

**GitHub** (the repository > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**):

| Name | Value |
| --- | --- |
| `APPLE_TEAM_ID` | your Team ID |
| `ASC_KEY_ID` | the API key's Key ID (step 3a) |
| `ASC_ISSUER_ID` | the Issuer ID (step 3a) |
| `ASC_KEY_P8` | open the API key `.p8` file in a text editor and paste all of it |

GitHub secrets stay hidden even though the repository is public.

---

## Step 8: Build it and get it in TestFlight

1. Make sure this branch's changes are on the branch GitHub uses by default (merge it, or pick this branch in step 3).
2. On GitHub, open the repository > **Actions** > **Build iPhone app** > **Run workflow**.
3. Version: `1.0`. Leave **Send it to TestFlight** checked. Click **Run workflow**.
4. Wait about 20 minutes for a green check. (If it fails, open the run and send me the red error text. Don't send the keys.)
5. The finished `.ipa` file is also saved at the bottom of the run page under **Artifacts**, in case you ever want to upload it yourself with Apple's **Transporter** app on a Mac. You don't need to, though. The build already went to Apple.
6. In App Store Connect > your app > **TestFlight**, wait for the build to finish **Processing** (10 to 30 minutes).
7. **Internal Testing** > **+** > make a group, add yourself (and anyone on your App Store Connect team).
8. Install the **TestFlight** app on your iPhone and open the invite.

Each time you run the workflow it numbers the build for you. Bump the version (1.1, 1.2...) when you send an update to the App Store.

**Test this on your phone before submitting:**
* Sign up, set up a business, accept the notification popup.
* From another account, ask for time off: the manager's phone should get a notification.
* Publish a week: the team's phones get "New schedule is up."
* Open **Settings** > **Plan and billing** and buy a plan. TestFlight purchases are free, they use a test Apple account. Then try **Restore purchases**.
* Turn on Airplane mode and open the app: you should see the "Can't connect" screen.
* Try **Delete my account** on a throwaway account.

---

## Step 9: The App Store listing

In App Store Connect > your app > the **1.0 Prepare for Submission** page.

**Screenshots:** upload the 4 images in `mobile/store/screenshots/` to the **6.9" Display** slot (they're the right size, 1320 by 2868). The app is iPhone only, so you don't need iPad ones.

**Promotional text:**
> Build your team's week in minutes. Everyone gets their shifts on their phone, plus a heads up when anything changes.

**Description:**
> ReedScheduling is the easy way to make your team's work schedule and share it.
>
> Set up your shifts once, fill the week with a tap, and publish. Everyone on your team gets their schedule on their phone with a notification, and a reminder before each shift.
>
> FOR MANAGERS
> • Shift templates for the shifts you use all the time, like Opening or Closing
> • Fill the week: hands out open shifts while respecting when people can't work
> • Drag and drop shifts between people and days
> • See everyone's availability and time off right on the schedule
> • Priority people for certain shifts
> • Approve time off requests in one tap
> • Undo and redo any change
> • Invite your whole team at once
>
> FOR YOUR TEAM
> • Your next shift and your week, right when you open the app
> • Notifications when the schedule is posted or your shifts change
> • Set when you can and can't work, and the hours you want
> • Ask for time off
> • Sync your shifts to your phone's calendar
>
> PLANS
> Every new business starts with a 3 day free trial. After that, plans are based on team size and can be paid monthly or yearly. Payment is charged to your Apple ID and renews on its own unless you turn it off at least 24 hours before the end of the current period. Manage or cancel any time in your iPhone's Settings.
>
> Terms of use: https://reedscheduling.onrender.com/terms
> Privacy policy: https://reedscheduling.onrender.com/privacy

**Keywords:** `schedule,shifts,employee,staff,roster,work,team,rota,timesheet,availability,time off,manager`

**Support URL:** `https://reedscheduling.onrender.com/support`
**Marketing URL:** `https://reedscheduling.onrender.com`

**App Information** page:
* Category: **Business** (second: **Productivity**)
* Privacy Policy URL: `https://reedscheduling.onrender.com/privacy`
* Age rating: answer **None** to everything, which gives 4+
* License agreement: leave Apple's standard one

**App Privacy** page (click **Get Started**). Answer **Yes, we collect data**, then pick:
* **Contact Info:** Name, Email Address
* **User Content:** Other User Content (schedules, availability and notes)
* **Identifiers:** User ID
* **Purchases:** Purchase History

For each one: used for **App Functionality**, **linked to the user**, **not used for tracking**.

**Pricing and Availability:** Price **Free** (the plans are the subscriptions). Pick the countries you want (or all).

---

## Step 10: Get ready for the reviewer, then submit

1. **Make a demo account for Apple.** On the website, sign up with a new email (like a new Gmail just for this). Set up a sample business with a few people, templates, and a published week. The **Fill the week** button makes this quick.
2. In **Site admin**, click **14 days** on that business so the reviewer gets a working trial and can also see the plans to buy. (**Don't** switch it to Free, or there'll be no plans to show them.)
3. On the version page, scroll to **In-App Purchases and Subscriptions** and **add all 8 subscriptions**. The first subscriptions have to go in with an app version, or they won't get reviewed.
4. **Build:** pick the build you tested in TestFlight.
5. **App Review Information:** fill in the demo email and password, your phone number and email. **Notes** (copy this and adjust it):

   > ReedScheduling is a work scheduling app for businesses and their employees. Managers build and publish the weekly schedule. Employees see their shifts, set their availability and ask for time off.
   >
   > Demo account (business owner): the email and password above. It has a sample business with a published schedule.
   >
   > Subscriptions: a business gets a 3 day free trial, then the owner picks a plan by team size (Settings > Plan and billing, or it shows on its own once the trial ends). In the app, plans are sold only through In App Purchase. Businesses can also subscribe on our website. A plan bought on either one unlocks the business in both places, and the same plans are always available in the app.
   >
   > Push notifications are sent when a schedule is published or changed, for time off requests and answers, and as shift reminders.
   >
   > Account deletion: Settings > Delete my account.

6. Click **Add for Review**, then **Submit for Review**.
7. Keep an eye on your email. If Apple asks a question, answer in App Store Connect's **App Review** messages as soon as you can. Fast answers mean a faster approval.

---

## Ways to get approved the first time

These are the most common reasons apps like this get rejected, and what's already covered:

* **"Your app is just a website" (guideline 4.2).** Covered by real phone features: push notifications, Apple payments, the offline screen. Mention the notifications in your review notes (the notes above do).
* **Payments (3.1.1).** Plans in the app are only sold through Apple. No website prices or "pay on our site" links in the app. Already handled, just don't add any.
* **Subscription info (3.1.2).** The plan screen shows the price, how long, that it renews, how to cancel, and links to Terms and Privacy. Your description has the same. Done.
* **Account deletion (5.1.1).** In Settings. Done.
* **The app didn't load / couldn't sign in (2.1).** Upgrade Render (step 1), and test the demo login yourself right before you submit.
* **Missing contact info (1.5).** Set `SUPPORT_EMAIL` in Render so the Support page shows it.
* **Broken purchase during review.** Make sure the Paid Apps agreement says **Active** and all 8 subscriptions say **Ready to Submit** before you submit.

---

## After it's live

* **Most updates need nothing from Apple.** The app loads your live site, so anything you change on the website shows up in the app as soon as Render finishes deploying. Only changes to the `mobile/` folder need a new build and review.
* To send a new build: **Actions** > **Build iPhone app** > **Run workflow** with a higher version (like `1.1`), then make a new version in App Store Connect and submit it.
* Your money: Apple pays out monthly (about 33 days after the end of each month). Stripe pays out to your bank every few days.
* Site admin shows who's paying, who's on a trial, and lets you make any business free.
