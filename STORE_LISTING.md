# Billfold Finch — store listing copy and assets

Everything below fits each store's field limits (counts are given per field). Paste as-is.

## Identity

| Field | Value |
|-------|-------|
| App name | Billfold Finch (App Store name: "Billfold Finch: Bill Tracker" from 1.1) |
| iOS bundle identifier | `com.tyjcraw.subtally` (internal only, never shown to users; it cannot be changed after the first upload) |
| Android package | `com.tyjcraw.subtally` |
| Version | 1.1.0 (1.0.0 released 9 Nov 2026) |
| Primary category | Finance |
| Secondary category (App Store) | Productivity |
| Price | Free, with one in-app purchase (`subtally_pro_lifetime`, non-consumable, USD 4.99) |
| Contains ads | Yes (banner only, free tier) |
| Age rating | 4+ / Everyone |
| Privacy policy URL | https://tjcraw6589.github.io/bowerly/privacy.html |
| Support URL | https://tjcraw6589.github.io/bowerly/ |
| Marketing URL | https://tjcraw6589.github.io/bowerly/ (AdMob reads the developer website from this field and looks for https://tjcraw6589.github.io/app-ads.txt, served by the `Tjcraw6589/tjcraw6589.github.io` repository) |
| Support email | tyjcraw@gmail.com |

The name "Billfold Finch" was checked against the App Store on 26 October 2026 and no app uses it.

## Apple App Store

**Name** (30 max, 21 used; from 1.1)
```
Billfold Finch: Bill Tracker
```

**Subtitle** (30 max, 29 used; from 1.1)
```
Subscription manager, offline
```

**Promotional text**

Track rent, utilities and subscriptions in one place. Check off due dates, see what is overdue and get reminders before free trials end. No account needed.

**Keywords**

reminder,due,organizer,checklist,recurring,rent,utility,renewal,expense,planner,calendar,budget

**Description**

Billfold Finch keeps your bills and subscriptions in one list. See upcoming dates and estimated costs, even when you are offline. No bank login. No account.

YOUR DUE DATES
• Add rent, utilities, insurance and subscriptions with a name, amount and date.
• Track a single date or a schedule that repeats every week, two weeks, month, quarter, year or a custom interval.
• Check off each due date and undo mistakes. Overdue dates stay visible until you check them off. Choose Dates only if you just need the schedule.
• See the next 7, 30 or 90 days, with overdue items first.

REMINDERS AND TOTALS
• Set reminders for the due date or 1, 3 or 7 days before. Get an alert before a free trial ends.
• See estimated monthly and yearly totals, with bills and subscriptions shown separately.
• Enter a typical amount for costs that vary. Billfold Finch keeps different currencies separate.

FREE AND PRO
Track up to 10 active items for free. Billfold Finch Pro is a single purchase with no recurring fee. Pro removes ads and includes unlimited items, spending by category, a 12 month outlook, custom categories and CSV import and export. Restore Pro with the same App Store account.

PRIVACY
Billfold Finch is a tracker. It records only what you enter and never connects to your bank or changes your services. Your list stays on your device unless you export it. The free version shows banner ads.

Support is available at tyjcraw@gmail.com.

**What's New (1.1.0)**

• Choose a checklist or a simple schedule for each bill. Check off due dates and undo changes in your list.
• See deadlines and estimated totals more clearly. Reminders and spreadsheets use the same tracking terms.
• Updated schedules keep your previous checkmarks. Reminders now refresh when you return to the app.
• Older Billfold Finch spreadsheets still import.
• Pro is easier to restore if the store is unavailable.

**App Privacy (nutrition labels)**

Answer "Yes, we collect data from this app", then:

| Data type | Linked to user | Used for tracking | Purpose | Source |
|-----------|----------------|-------------------|---------|--------|
| Identifiers → Device ID | No | Yes | Third-Party Advertising | Google AdMob SDK (free tier only) |
| Location → Coarse Location | No | No | Third-Party Advertising | AdMob (derived from IP) |
| Usage Data → Advertising Data | No | No | Third-Party Advertising | AdMob |
| Diagnostics → Performance Data | No | No | App Functionality | AdMob SDK telemetry |
| Purchases → Purchase History | No | No | App Functionality | RevenueCat (unlocks Pro) |

Not collected: contact info, financial info (the app never sees card or bank data, and bill amounts stay on the device), user content, browsing or search history, contacts, health, photos.

**In-app purchase**

| Field | Value |
|-------|-------|
| Type | Non-Consumable |
| Reference name | Billfold Finch Pro |
| Product ID | `subtally_pro_lifetime` (internal, cannot be changed) |
| Price | USD 4.99 (Apple sets the other countries automatically) |
| Display name | Billfold Finch Pro |
| Description (45 max, 35 used) | Remove ads, unlimited bills, export |
| Review notes | One-time unlock. Open Settings → "See Pro" → "Unlock Pro" with a sandbox account. After purchase the banner disappears, the Insights tab shows the category and timeline charts, and Settings → Export/Import/Manage categories open instead of showing the Pro screen. |

## Google Play (for later; the app is iOS-only for now)

**App name** (30 max)
```
Billfold Finch: Bills & Subscriptions
```

**Short description** (80 max)
```
Track bills and subscriptions offline. Check off dates and set reminders.
```

**Full description**: use the App Store description above, replacing "App Store account" with "Google account".

**Store settings**

| Field | Value |
|-------|-------|
| App category | Finance |
| Tags | Budgeting, Personal finance, Productivity |
| Contains ads | Yes |
| In-app products | Yes: `subtally_pro_lifetime` (one-time, "Billfold Finch Pro") |
| Content rating (IARC) | Answer "No" to every content question; result Everyone / PEGI 3 |
| Target audience | 18 and over |
| Financial features | None (it does not move money or offer loans; answer "My app doesn't provide any financial features") |

**Data safety form**

| Data type | Collected | Shared | Ephemeral | Required | Purposes |
|-----------|-----------|--------|-----------|----------|----------|
| Device or other IDs | Yes | Yes | No | Yes (free tier) | Advertising or marketing |
| Location → Approximate location | Yes | Yes | Yes | Yes (free tier) | Advertising or marketing |
| App activity → App interactions | Yes | Yes | No | Yes (free tier) | Advertising or marketing |
| App info and performance → Diagnostics | Yes | Yes | No | Yes | Analytics (SDK telemetry) |
| Financial info → Purchase history | Yes | Yes | No | Yes | App functionality |

Security practices: encrypted in transit **Yes**; users can request deletion **Yes** ("All bill and subscription data is stored on the device and deleted with 'Delete all data' or by uninstalling.").

**Feature graphic**: `store/feature-graphic.png` (1024x500, generated by `npm run assets`).

## Screenshot plan

Generated by `npm run screenshots` from the web build at exact store sizes into `store/screenshots/<device>/`. They show the real app UI with sample bills and subscriptions (dates are relative to the day they are generated).

| # | File | Screen | Suggested caption |
|---|------|--------|-------------------|
| 1 | 01-bills | Bills tab: total, bills vs subscriptions, an overdue bill | "Every bill and subscription, one place" |
| 2 | 02-upcoming | Upcoming: overdue first, Check off buttons | "See which dates are overdue" |
| 3 | 03-insights | Insights: bills vs subscriptions, biggest costs, categories | "See where the money goes" |
| 4 | 04-detail | Rent details with a checklist | "Check off dates as you go" |
| 5 | 05-editor | Editing a bill whose amount changes | "Add rent, power or a phone plan in seconds" |
| 6 | 06-dark-bills | Dark mode | "Light or dark, your choice" |
| 7 | 07-pro | Pro screen | "Pro is a one-time purchase, not a subscription" |
| 8 | 08-onboarding | First onboarding screen | "No account. No bank link. Works offline." |

| Store slot | Device folder | Pixels |
|------------|---------------|--------|
| App Store iPhone 6.9" (required) | `iphone-6.9` | 1320 x 2868 |
| App Store iPhone 6.5" | `iphone-6.5` | 1284 x 2778 |
| App Store iPad 13" (required, iPad is supported) | `ipad-13` | 2064 x 2752 |
| Google Play phone | `android-phone` | 1080 x 1920 |
| Google Play 10" tablet | `android-tablet-10` | 1600 x 2560 |

## Search terms

Compare search impressions and first downloads by country for two full weeks before and after release.
