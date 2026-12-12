// Privacy policy, terms, support and account deletion pages. Apple and Google need links to these.
// Set SUPPORT_EMAIL in Render so people (and Apple) have a way to reach you.
import { APP_NAME } from './config.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const UPDATED = 'December 11, 2026';

function contact() {
  const mail = process.env.SUPPORT_EMAIL;
  return mail
    ? `email us at <a href="mailto:${esc(mail)}">${esc(mail)}</a>`
    : 'reach us through the contact details on our App Store or Google Play page';
}

function page(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} · ${esc(APP_NAME)}</title>
<link rel="icon" href="/icons/favicon-32.png">
<style>
  body { margin: 0; background: #f7f5f0; color: #1f2d2b; font: 16px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 720px; margin: 0 auto; padding: max(28px, env(safe-area-inset-top)) 22px 64px; }
  a { color: #0f8a7f; }
  .brand { display: inline-flex; align-items: center; gap: 10px; font-weight: 700; color: inherit; text-decoration: none; }
  .brand img { width: 30px; height: 30px; }
  h1 { font-size: 30px; margin: 26px 0 4px; letter-spacing: -.01em; }
  h2 { font-size: 19px; margin: 30px 0 6px; }
  .muted { color: #5b6b68; }
  ul { padding-left: 22px; }
  li { margin: 4px 0; }
  .card { background: #fff; border-radius: 18px; padding: 18px 20px; box-shadow: 0 1px 2px rgba(0,0,0,.05); margin-top: 18px; }
  nav { margin-top: 40px; display: flex; gap: 18px; flex-wrap: wrap; font-size: 15px; }
</style>
</head>
<body>
<main>
  <a class="brand" href="/"><img src="/icons/icon.svg" alt="">${esc(APP_NAME)}</a>
  ${body}
  <nav><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a><a href="/">Open ${esc(APP_NAME)}</a></nav>
</main>
</body>
</html>`;
}

export function privacyPage() {
  return page('Privacy policy', `
  <h1>Privacy policy</h1>
  <p class="muted">Last updated ${UPDATED}</p>
  <p>${esc(APP_NAME)} helps teams make and share work schedules. This page explains what we keep, why, and what you can do about it. The short version: we only keep what the app needs to work, we never sell it, and there are no ads or trackers.</p>

  <h2>What we keep</h2>
  <ul>
    <li><b>Your account:</b> your name, email address and a scrambled (hashed) copy of your password.</li>
    <li><b>Your team’s schedule:</b> businesses, roles, shift templates, shifts, availability, time off requests and notes that you or your manager add.</li>
    <li><b>Phone notifications:</b> if you allow notifications, a device token from Apple or Google so we can send them.</li>
    <li><b>Plan details:</b> which plan a business has and when it renews. Payments go through Apple or Google Play. We never see or store your card details.</li>
  </ul>

  <h2>How we use it</h2>
  <p>Only to run the app: showing schedules to the right people, sending schedule emails, reminders and notifications you’ve turned on, keeping your account secure, and handling your plan. We don’t use it for ads and we don’t sell or rent it to anyone.</p>

  <h2>Who can see it</h2>
  <p>People on your team see the schedule and their own details. Managers also see team members’ availability, time off and contact email. We use a few trusted services to run the app, and they only get what they need for that job: Render (hosting), Neon (database), Brevo (sending emails), Apple (iPhone notifications and payments), Google (Android notifications through Firebase, and payments through Google Play) and RevenueCat (keeping track of plans).</p>

  <h2>Cookies</h2>
  <p>We use one cookie to keep you signed in. That’s it. No tracking or advertising cookies.</p>

  <h2>Keeping it and deleting it</h2>
  <p>We keep your information while you have an account. You can delete your account at any time in the app under <b>Settings</b> (or <b>Me</b>) &gt; <b>Delete my account</b> (more ways on our <a href="/delete-account">account deletion page</a>). That removes your account right away, and any business you own along with its schedule. Copies in our backups are gone within 30 days. You can also ask us to delete or send you a copy of your information.</p>

  <h2>Kids</h2>
  <p>${esc(APP_NAME)} is meant for work teams and isn’t for children under 13.</p>

  <h2>Changes and questions</h2>
  <p>If we change this policy we’ll update the date above, and tell you in the app for anything big. Questions? Please ${contact()}.</p>`);
}

export function termsPage() {
  return page('Terms of use', `
  <h1>Terms of use</h1>
  <p class="muted">Last updated ${UPDATED}</p>
  <p>By using ${esc(APP_NAME)} you agree to these terms. If you got the app from the App Store, Apple’s standard license agreement also applies. If you got it from Google Play, Google Play’s terms also apply.</p>

  <h2>Your account</h2>
  <p>Keep your password to yourself and tell us if you think someone else got into your account. You’re responsible for what happens in your account and for the information you add, including about your team.</p>

  <h2>Free trial and plans</h2>
  <ul>
    <li>Every new business gets a free trial. No card is needed to start it.</li>
    <li>After the trial, a business needs a plan to keep using the schedule. Plans are priced by team size and billed monthly or yearly. Yearly plans cost less per month.</li>
    <li><b>Plans renew on their own</b> at the end of each month or year until you cancel. You can cancel any time, and the plan keeps working until the end of the time you already paid for.</li>
    <li><b>Bought on iPhone:</b> payment is charged to your Apple ID when you confirm. It renews unless you turn it off at least 24 hours before the end of the current period, and your account is charged for the renewal within 24 hours before that. You can manage or cancel it in your iPhone’s Settings &gt; your name &gt; Subscriptions. Refunds for these are handled by Apple.</li>
    <li><b>Bought on Android:</b> payment is charged to your Google Play account when you confirm. It renews unless you cancel before the end of the current period. You can manage or cancel it in the Google Play Store app &gt; your profile picture &gt; Payments and subscriptions &gt; Subscriptions. Refunds for these are handled by Google.</li>
    <li>If a team grows past its plan’s size, you’ll need to switch to a bigger plan to add more people.</li>
  </ul>

  <h2>Fair use</h2>
  <p>Please don’t use ${esc(APP_NAME)} for anything illegal, to harass anyone, to send spam, or to try to break or overload the service.</p>

  <h2>The service</h2>
  <p>We work hard to keep ${esc(APP_NAME)} running well and your information safe, but the app is provided as is. We can’t promise it will never have a problem, and we aren’t responsible for losses from things like a missed shift or a schedule mistake. Always double check anything important. As far as the law allows, our total responsibility to you is limited to what you paid us in the last 12 months.</p>

  <h2>Ending things</h2>
  <p>You can stop using the app and delete your account at any time. We may close accounts that break these terms.</p>

  <h2>Changes and questions</h2>
  <p>If we change these terms we’ll update the date above. Questions? Please ${contact()}.</p>`);
}

export function supportPage() {
  return page('Support', `
  <h1>Support</h1>
  <p>Need a hand? Please ${contact()} and we’ll get back to you as soon as we can, usually within a day.</p>
  <div class="card">
    <h2 style="margin-top:0">Quick answers</h2>
    <p><b>How do I join my team?</b><br>Open the invite link your manager sent, or sign up with the same email they used.</p>
    <p><b>How do I set up my business?</b><br>Sign up, then follow the steps. You get a free trial, no card needed.</p>
    <p><b>How do I change or cancel my plan?</b><br>The owner can do it in <b>Settings</b> &gt; <b>Plan and billing</b>. On iPhone you can also cancel in Settings &gt; your name &gt; Subscriptions. On Android, in the Google Play Store app &gt; your profile picture &gt; Payments and subscriptions.</p>
    <p><b>How do I turn notifications on or off?</b><br>In the app go to <b>Settings</b> (or <b>Me</b>). You can also change them in your phone’s settings.</p>
    <p><b>How do I delete my account?</b><br>See our <a href="/delete-account">account deletion page</a>.</p>
  </div>`);
}

export function deletePage() {
  return page('Delete your account', `
  <h1>Delete your ${esc(APP_NAME)} account</h1>
  <p>You can delete your account and its information at any time. There are three ways:</p>
  <div class="card">
    <p><b>1. In the app</b><br>Open ${esc(APP_NAME)}, go to <b>Settings</b> (or <b>Me</b>), tap <b>Delete my account</b>, and type your password to confirm.</p>
    <p><b>2. In a web browser</b><br>Sign in at <a href="/login?next=/settings">this page</a>, then choose <b>Delete my account</b> in Settings.</p>
    <p style="margin-bottom:0"><b>3. Ask us</b><br>Can’t sign in? Please ${contact()} from the email address on your account and ask us to delete it. We’ll do it within 7 days.</p>
  </div>
  <h2>What gets deleted</h2>
  <ul>
    <li>Your account: your name, email address and password.</li>
    <li>Your phone notification tokens and settings.</li>
    <li>Any business you own, with its whole schedule, roles, templates, availability and time off, for everyone on that team.</li>
  </ul>
  <p>If you’re on someone else’s team, that team keeps a record of your name and email on their schedule until a manager removes you. Copies in our backups are gone within 30 days.</p>
  <p><b>Paying for a plan?</b> Deleting your account doesn’t cancel a subscription with Apple or Google. Cancel it on your phone first: on iPhone in Settings &gt; your name &gt; Subscriptions, or on Android in the Google Play Store app &gt; Payments and subscriptions.</p>`);
}
