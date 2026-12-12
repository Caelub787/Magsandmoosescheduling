# Getting ReedScheduling on the App Store and Google Play

Everything you need, in the order to do it. Some steps wait on Apple or Google, so start those first (they're marked **Start now**).

People only use ReedScheduling through the iPhone and Android apps. Your server stays on Render at `reedscheduling.onrender.com`. That's just where the apps get their data from, you don't need your own domain or a website.

---

## How long does it take?

**iPhone (App Store)**

| Step | Usual wait |
| --- | --- |
| Apple's Paid Apps agreement (needed to sell subscriptions) | A few hours to 2 days after you fill in tax and bank info |
| Building the app (GitHub does it for you) | About 15 to 25 minutes |
| Apple processing a new build before it shows in TestFlight | 10 to 30 minutes |
| TestFlight for you and your own team | Right away once processed, no review |
| **App Store review** | **Usually 24 to 48 hours** |
| If they reject something | You fix it and resubmit, usually another day |

**Realistic total for iPhone: about 3 to 7 days.**

**Android (Google Play)**

| Step | Usual wait |
| --- | --- |
| Making a Google Play developer account ($25 one time) and checking your ID | 1 to 3 days, sometimes longer |
| Building the app (GitHub does it for you) | About 10 minutes |
| Internal testing (you and up to 100 people) | Right away, no review |
| **Closed test with 12 testers for 14 days in a row** | **14 days.** Only for new **personal** accounts, see below |
| **Google Play review** | **Usually 1 to 3 days**, can be up to 7 for a brand new account |

**Realistic total for Android: about 3 weeks with a personal account, about 1 week with an organization account.**

**The 14 day rule:** Google makes new **personal** developer accounts run a closed test with at least **12 testers** who stay opted in for **14 days in a row** before you can launch to everyone. Friends, family and coworkers with Android phones count. **Organization** accounts don't have this rule, but they need a free D-U-N-S number for your business (that takes about 1 to 2 weeks to get from Dun & Bradstreet). If you already have a D-U-N-S number or a registered business, the organization account is faster. Otherwise go personal and start the closed test as early as you can. Google sometimes changes these rules, so check what Play Console tells you.

If iPhone is truly urgent, you can ask Apple for an expedited review (App Store Connect > Contact Us > "Request an expedited app review"). Save it for when you really need it.

---

## What I built

* **The iPhone app and the Android app** (`mobile/` folder). They open your server inside a real app, so every change you push to GitHub shows up in both apps right away, no new review needed. On top of that they add:
  * **Push notifications** for: a new schedule posted, your shifts changed, time off asked for (to managers), time off answered, and shift reminders.
  * **Paying through Apple or Google Play** for plans.
  * An "offline" screen if the phone has no internet.
* **Plans and a 3 day free trial.** Anyone can sign up and set up a business, no approval needed. After 3 days the owner picks a plan in the app:

  | Plan | Team size |
  | --- | --- |
  | Small team | up to 49 |
  | Growing team | 50 to 99 |
  | Large team | 100 to 999 |
  | Huge team | 1,000+ |

  If the trial ends without a plan, the schedule locks (nothing is deleted) and the owner sees the plans. Everyone else sees "ask the owner to pick a plan." If a team grows past its plan, adding more people asks the owner to switch to a bigger plan.
* **One plan works everywhere.** A plan bought on an iPhone also unlocks the business for the team on Android, and the other way around. To change or cancel it, the owner uses the same kind of phone they bought it on (the app tells them).
* **Site admin page:** shows every business and its plan, a **Free** switch to let any business use it for free, and a **14 days** button to stretch a trial. **Your own businesses are always free.**
* **Privacy, Terms, Support and Delete account pages** at `/privacy`, `/terms`, `/support` and `/delete-account` (Apple and Google require these).
* **Delete my account** in Settings.
* **Store screenshots** already made, in `mobile/store/screenshots/`.
* **Your Android upload key.** I sent it to you as files. Keep them safe, they go into GitHub secrets in step 6.

**Plans stay off until you add the RevenueCat keys in Render** (`REVENUECAT_APPLE_KEY` or `REVENUECAT_GOOGLE_KEY`). Until then everyone uses it for free, on the website too. The moment you add them, every business gets a fresh 3 day trial starting right then. If any of those are friends or people you want to keep free, flip on **Free** for them in Site admin.

---

## Prices and the store cut

Apple and Google both take **15%** of subscriptions. For Google that's automatic. For Apple you have to join the **App Store Small Business Program** (free, for anyone making under $1 million a year), otherwise it's 30% for the first year. Step 2 covers it.

I suggest setting the store prices a bit higher so you take home about what you wanted ($25, $40, $75, $150 a month, with 5% off yearly):

| Plan | Monthly | You keep | Yearly | You keep |
| --- | --- | --- | --- | --- |
| Small team | $29.99 | about $25.49 | $334.99 | about $284.74 |
| Growing team | $46.99 | about $39.94 | $535.99 | about $455.59 |
| Large team | $87.99 | about $74.79 | $1,005.99 | about $855.09 |
| Huge team | $175.99 | about $149.59 | $2,011.99 | about $1,710.19 |

Use the same prices in both stores. If Apple doesn't offer an exact price, pick the closest one. If you'd rather keep $24.99, $39.99 and so on and just eat the 15%, that's fine too. The app shows whatever price the store has, in the person's own currency, so you never have to change anything in the code.

---

## Step 1: Upgrade Render (do this first)

On Render's free plan the server falls asleep and takes up to a minute to wake up. If a reviewer opens the app and stares at a blank screen for a minute, **they will reject it**. Paying customers shouldn't wait either.

1. Go to dashboard.render.com and open your **reedscheduling** service.
2. **Settings** > **Instance Type** > pick **Starter** ($7 a month).

---

## Step 2: Apple setup (**Start now**)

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
4. Under Capabilities, check **Push Notifications**. Click **Continue** and **Register**.

**d) Make the app in App Store Connect**
1. **Apps** > blue **+** > **New App**.
2. Platform **iOS**, Name `ReedScheduling` (if it's taken, try `ReedScheduling: Team Shifts`), Language English (U.S.), Bundle ID `com.reedscheduling.app`, SKU `reedscheduling1`, User Access **Full Access**.

**e) The Apple keys.** **Never paste a key into a chat or a GitHub file.** They only go into GitHub's secret settings and Render's environment settings.
1. **App Store Connect API key** (lets GitHub build and upload the app): App Store Connect > **Users and Access** > **Integrations** > **App Store Connect API** > **Team Keys** > **+**. Name it `GitHub`, Access **Admin**. Download the `.p8` file (only once, keep it safe). Write down the **Key ID** and the **Issuer ID**.
2. **Push key:** developer.apple.com > **Certificates, IDs & Profiles** > **Keys** > **+**. Name `Push`, check **Apple Push Notifications service (APNs)**, Configure > **Sandbox & Production**. Save, **Continue**, **Register**. Download the `.p8` and write down the **Key ID**.
3. **In App Purchase key** (for RevenueCat): App Store Connect > **Users and Access** > **Integrations** > **In-App Purchase** > **+**. Name it `RevenueCat`, download the `.p8` and write down the **Key ID**.
4. Your **Team ID** is at developer.apple.com > **Account** > **Membership details**.

**f) Subscriptions**
1. Open your app > **Monetization** > **Subscriptions** > under Subscription Groups click **Create**. Name it `Plans`.
2. Make these 8 subscriptions, in this order. **Product IDs must match exactly**:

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

   Apple ranks them top to bottom (biggest plan first). That's how it knows switching to a bigger plan is an upgrade. If the order comes out different, drag them into this order.
3. For each one: set the **price**, add an English **Localization** (Display name like `Small team, monthly`, Description like `Up to 49 people, billed monthly`), and under **Review Information** add a screenshot of the Plan and billing screen (take one in TestFlight later) and a note like `Unlocks scheduling for one business with up to 49 people.`
4. Don't add a free trial offer. The app already gives every business its own 3 day trial.
5. On the group page, add a group **Localization**: Display name `ReedScheduling Plans`.

---

## Step 3: Google Play setup (**Start now**)

**a) Developer account**
1. Go to **play.google.com/console/signup**. Pick **Personal** or **Organization** (see "The 14 day rule" at the top). Pay the $25 and finish the ID check.
2. Once you're in, go to **Settings** > **Payments profile** and set up your bank and tax info so you can get paid.

**b) Make the app**
1. **Create app**. Name `ReedScheduling`, Language English (United States), **App**, **Free**. Check the boxes and click **Create app**.

**c) Subscriptions.** Google only lets you make these after the first build is uploaded, so come back to this after step 7.
1. **Monetize with Play** > **Products** > **Subscriptions** > **Create subscription**. Make these 4:

   | Product ID | Name |
   | --- | --- |
   | `rs.small` | Small team |
   | `rs.medium` | Growing team |
   | `rs.large` | Large team |
   | `rs.huge` | Huge team |

2. In each one, add two **base plans**, both **Auto renewing**:
   * Base plan ID `monthly`, billing period **1 month**
   * Base plan ID `yearly`, billing period **1 year**
3. Set prices (click **Set prices** on each base plan, then **Activate** it). Same prices as the table above.
4. Under each subscription, the **Benefits** can be like `Scheduling for up to 49 people`.

---

## Step 4: Firebase (Android notifications)

1. Go to **console.firebase.google.com** > **Create a project**, name it `ReedScheduling`. You can turn off Google Analytics.
2. Click the **Android** icon to add an Android app. Package name `com.reedscheduling.app`, nickname `ReedScheduling`. Click **Register app**.
3. Download **google-services.json**. You'll paste the whole file into a GitHub secret in step 6. Skip the rest of Firebase's steps, they're already done in the code.
4. Click the gear > **Project settings** > **Service accounts** > **Generate new private key** > **Generate key**. This downloads a `.json` file. You'll paste it into Render in step 6. Keep it private.

---

## Step 5: RevenueCat (keeps track of payments from both stores, free until you make $2,500 a month)

1. Sign up at **revenuecat.com** and make a new **Project** called `ReedScheduling`.
2. **Apps** > **+ New** > **App Store**. Name `ReedScheduling iOS`, Bundle ID `com.reedscheduling.app`. Upload the **In App Purchase key** `.p8` from step 2e with its Key ID and Issuer ID.
3. RevenueCat shows an **App Store Server Notifications URL**. Paste it into App Store Connect > your app > **App Information** > **App Store Server Notifications** (Production and Sandbox, Version 2).
4. **Apps** > **+ New** > **Play Store**. Name `ReedScheduling Android`, Package name `com.reedscheduling.app`. RevenueCat walks you through giving it access to Play Console (it needs a Google service account). Follow their steps, it takes about 10 minutes. It also gives you a Pub/Sub topic to paste into Play Console > **Monetize with Play** > **Monetization setup** > **Real time developer notifications**.
5. **Product catalog** > **Products**: import the 8 Apple products and the 8 Google ones (they look like `rs.small:monthly`). Make an **Entitlement** called `pro` and attach all 16.
6. **Product catalog** > **Offerings** > make an offering called `default` (set it as **Current**). Add these 8 **packages**. Use **Custom** for the identifier and type it exactly. Each one gets the Apple product and the Google product:

   | Package identifier | Apple product | Google product |
   | --- | --- | --- |
   | `small_monthly` | `rs.small.monthly` | `rs.small:monthly` |
   | `small_yearly` | `rs.small.yearly` | `rs.small:yearly` |
   | `medium_monthly` | `rs.medium.monthly` | `rs.medium:monthly` |
   | `medium_yearly` | `rs.medium.yearly` | `rs.medium:yearly` |
   | `large_monthly` | `rs.large.monthly` | `rs.large:monthly` |
   | `large_yearly` | `rs.large.yearly` | `rs.large:yearly` |
   | `huge_monthly` | `rs.huge.monthly` | `rs.huge:monthly` |
   | `huge_yearly` | `rs.huge.yearly` | `rs.huge:yearly` |

7. **API keys:** copy the **Apple public key** (starts with `appl_`) and the **Google public key** (starts with `goog_`). Then make a **Secret API key** (version **V1**) and copy it.
8. **Integrations** > **Webhooks** > **Add**:
   * URL: `https://reedscheduling.onrender.com/api/revenuecat/webhook`
   * Authorization header: make up a long random password (like 30 random letters and numbers). You'll put the same thing in Render.

---

## Step 6: Put the keys in Render and GitHub

**Render** (your service > **Environment** > **Add Environment Variable**), then **Save Changes** (it restarts by itself):

| Name | Value |
| --- | --- |
| `SUPPORT_EMAIL` | an email you're fine with customers, Apple and Google seeing |
| `REVENUECAT_APPLE_KEY` | the `appl_` key (step 5.7) |
| `REVENUECAT_GOOGLE_KEY` | the `goog_` key (step 5.7) |
| `REVENUECAT_SECRET_KEY` | the secret key (step 5.7) |
| `REVENUECAT_WEBHOOK_AUTH` | the password you made up (step 5.8) |
| `APNS_KEY_ID` | the push key's Key ID (step 2e) |
| `APNS_TEAM_ID` | your Team ID |
| `APNS_KEY` | open the push `.p8` file in a text editor and paste all of it, including the BEGIN and END lines |
| `FIREBASE_SERVICE_ACCOUNT` | open the Firebase private key `.json` (step 4.4) in a text editor and paste all of it |

Later, once the apps are live, also add `APP_STORE_URL` and `PLAY_STORE_URL` (the links to your app in each store). Then anyone who opens the server link in a browser gets buttons to download the app.

Then open **Site admin** in the app. The **What's connected** box should show check marks.

If you used the old Stripe keys (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), you can delete them from Render. They aren't used anymore.

**GitHub** (the repository > **Settings** > **Secrets and variables** > **Actions** > **New repository secret**):

| Name | Value |
| --- | --- |
| `APPLE_TEAM_ID` | your Team ID |
| `ASC_KEY_ID` | the App Store Connect API Key ID (step 2e) |
| `ASC_ISSUER_ID` | the Issuer ID (step 2e) |
| `ASC_KEY_P8` | open the API key `.p8` file in a text editor and paste all of it |
| `ANDROID_KEYSTORE_BASE64` | everything in the `upload.jks.base64.txt` file I sent you |
| `ANDROID_KEYSTORE_PASSWORD` | the text in the `password.txt` file I sent you |
| `GOOGLE_SERVICES_JSON` | open `google-services.json` (step 4.3) and paste all of it |

GitHub secrets stay hidden even though the repository is public. Keep your own copy of the Android key files somewhere safe too.

---

## Step 7: Build both apps and test them

Make sure this branch's changes are on the branch GitHub uses by default (merge it, or pick this branch when you run the build).

**iPhone, to TestFlight**
1. GitHub > the repository > **Actions** > **Build iPhone app** > **Run workflow**. Version `1.0`, leave **Send it to TestFlight** checked.
2. Wait about 20 minutes for a green check. (If it fails, open the run and send me the red error text. Don't send the keys.)
3. App Store Connect > your app > **TestFlight**. Wait for **Processing** to finish (10 to 30 minutes).
4. **Internal Testing** > **+** > make a group and add yourself. Install the **TestFlight** app on your iPhone and open the invite.

**Android, to Google Play internal testing**
1. GitHub > **Actions** > **Build Android app** > **Run workflow**. Version `1.0`.
2. Wait about 10 minutes for a green check. At the bottom of the run page under **Artifacts**, download the zip and unzip it. Inside is `app-release.aab`.
3. Play Console > your app > **Test and release** > **Testing** > **Internal testing** > **Create new release**. When it asks about app signing, keep **Google manages your app signing key** (the default). Upload the `.aab`, give it a name like `1.0`, **Next**, **Save and publish**.
4. On the **Testers** tab, make an email list with your Gmail and copy the **opt in link**. Open it on your Android phone and install the app from Google Play.
5. Now go back and do step 3c (the subscriptions), since Google lets you make them now.
6. **Want later builds to upload by themselves?** In Google Cloud make a service account, give it access in Play Console (**Users and permissions** > **Invite new users**, with **Release apps to testing tracks**), download its `.json` key and save it as a GitHub secret named `PLAY_SERVICE_ACCOUNT_JSON`. After that each build goes to internal testing as a draft on its own. Totally optional, uploading the `.aab` by hand is fine.

Each time you run a build it numbers itself. Bump the version (1.1, 1.2...) when you send an update.

**Test this on both phones before submitting:**
* Sign up, set up a business, accept the notification popup.
* From another account, ask for time off: the manager's phone should get a notification.
* Publish a week: the team's phones get "New schedule is up."
* **Settings** > **Plan and billing**: buy a plan. TestFlight purchases are free. For Android, add your Gmail under Play Console > **Settings** > **License testing** first so you aren't charged. Then try **Restore purchases**.
* Turn on Airplane mode and open the app: you should see the "Can't connect" screen.
* Try **Delete my account** on a throwaway account.

---

## Step 8: The App Store listing

In App Store Connect > your app > the **1.0 Prepare for Submission** page.

**Screenshots:** upload the 4 images in `mobile/store/screenshots/` to the **6.9" Display** slot (1320 by 2868). The app is iPhone only, so no iPad ones.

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
**Marketing URL:** leave it blank.

**App Information** page:
* Category: **Business** (second: **Productivity**)
* Privacy Policy URL: `https://reedscheduling.onrender.com/privacy`
* Age rating: answer **None** to everything, which gives 4+

**App Privacy** page (click **Get Started**). Answer **Yes, we collect data**, then pick:
* **Contact Info:** Name, Email Address
* **User Content:** Other User Content (schedules, availability and notes)
* **Identifiers:** User ID
* **Purchases:** Purchase History

For each one: used for **App Functionality**, **linked to the user**, **not used for tracking**.

**Pricing and Availability:** Price **Free** (the plans are the subscriptions). Pick the countries you want.

---

## Step 9: The Google Play listing

In Play Console > your app > **Dashboard**, work through **Set up your app**. Here's what to put:

* **Privacy policy:** `https://reedscheduling.onrender.com/privacy`
* **App access:** **All or some functionality is restricted**. Add the demo login (see step 10) with a note: `Sign in with this email and password. It's a business owner account with a sample schedule.`
* **Ads:** No, the app has no ads.
* **Content rating:** take the quiz. Category **Utility, Productivity, Communication, or Other**. Answer No to everything. You'll get Everyone.
* **Target audience:** **18 and over** only.
* **News app:** No.
* **Data safety:**
  * Does your app collect or share data? **Yes**. Is it encrypted in transit? **Yes**. Can people ask for their data to be deleted? **Yes**.
  * **Delete account URL:** `https://reedscheduling.onrender.com/delete-account`
  * Data collected (not shared): **Name**, **Email address**, **User IDs** (Personal info); **Purchase history** (Financial info); **Other in app messages** or **Other user generated content** (schedules, availability, notes). For each: **Collected**, not optional, used for **App functionality** and **Account management**.
* **Government apps:** No. **Financial features:** none. **Health:** none.
* **Main store listing:**
  * App name: `ReedScheduling`
  * Short description (80 letters max): `Make your team's work schedule in minutes. Shifts, time off and reminders.`
  * Full description: the same as Apple's, but change the PLANS part to: `Every new business starts with a 3 day free trial. After that, plans are based on team size and can be paid monthly or yearly through Google Play. Plans renew on their own until you cancel. Manage or cancel any time in the Google Play Store app under Payments and subscriptions.`
  * App icon (512 by 512): `mobile/store/play-icon-512.png`
  * Feature graphic (1024 by 500): `mobile/store/play-feature.png`
  * Phone screenshots: the same 4 images in `mobile/store/screenshots/`
  * Category: **Business**. Contact email: your support email.

---

## Step 10: Submit for review

**First, a demo account for the reviewers** (Apple and Google can share it):
1. In the app, sign up with a new email (like a new Gmail just for this). Set up a sample business with a few people, templates and a published week. **Fill the week** makes it quick.
2. In **Site admin**, click **14 days** on that business so reviewers get a working trial and can still see the plans. (**Don't** switch it to Free, or there'll be no plans to show them.)

**Apple**
1. On the version page, under **In-App Purchases and Subscriptions**, **add all 8 subscriptions**. The first ones have to go in with an app version.
2. **Build:** pick the build you tested in TestFlight.
3. **App Review Information:** the demo email and password, your phone number and email. **Notes:**

   > ReedScheduling is a work scheduling app for businesses and their employees. Managers build and publish the weekly schedule. Employees see their shifts, set their availability and ask for time off.
   >
   > Demo account (business owner): the email and password above. It has a sample business with a published schedule.
   >
   > Subscriptions: a business gets a 3 day free trial, then the owner picks a plan by team size (Settings > Plan and billing, or it shows on its own once the trial ends). Plans are only sold through In App Purchase.
   >
   > Push notifications are sent when a schedule is published or changed, for time off requests and answers, and as shift reminders.
   >
   > Account deletion: Settings > Delete my account.

4. **Add for Review**, then **Submit for Review**.

**Google**
1. **Personal account:** go to **Test and release** > **Testing** > **Closed testing** > **Create track** (or use **Alpha**). Make a release with the same `.aab`, add your 12+ testers (an email list or a Google Group), and send them the opt in link. They need to install it and **stay opted in for 14 days**. When the 14 days are done, Play Console shows an **Apply for production** button on the Dashboard. Answer its few questions about your test.
2. **Organization account** (or once you're allowed): **Test and release** > **Production** > **Create new release**, add the `.aab` (or **Add from library** to reuse the one you tested), **Next**, **Save**, then **Send for review** on the **Publishing overview** page.

Keep an eye on your email. If Apple or Google asks a question, answer fast. Fast answers mean a faster approval.

---

## Ways to get approved the first time

* **"Your app is just a website" (Apple 4.2).** Covered by real phone features: push notifications, store payments, the offline screen. The review notes mention them.
* **Payments (Apple 3.1.1 and Google's payments policy).** Plans are only sold through Apple or Google Play. No other prices or "pay somewhere else" links. Already handled, just don't add any.
* **Subscription info (Apple 3.1.2).** The plan screen shows the price, how long, that it renews, how to cancel, and links to Terms and Privacy. Done.
* **Account deletion.** In the app under Settings, and on the web at `/delete-account` for Google. Done.
* **The app didn't load or couldn't sign in.** Upgrade Render (step 1), and test the demo login yourself right before you submit.
* **Missing contact info.** Set `SUPPORT_EMAIL` in Render so the Support page shows it.
* **Broken purchase during review.** Make sure Apple's Paid Apps agreement says **Active**, the 8 Apple subscriptions say **Ready to Submit**, and the Google base plans are **Active** before you submit.
* **Google: Data safety doesn't match.** Fill it in exactly like step 9 says.

---

## After it's live

* **Most updates need nothing from Apple or Google.** The apps load your server, so anything you change shows up in both apps as soon as Render finishes deploying. Only changes to the `mobile/` folder need a new build and review.
* To send a new build: run **Build iPhone app** and **Build Android app** with a higher version (like `1.1`). Then make a new version in App Store Connect, and a new production release in Play Console.
* Add `APP_STORE_URL` and `PLAY_STORE_URL` in Render so the download buttons show up.
* Your money: Apple pays out monthly (about 33 days after the end of each month). Google pays out monthly too, around the 15th for the month before.
* Site admin shows who's paying, who's on a trial, and lets you make any business free.
