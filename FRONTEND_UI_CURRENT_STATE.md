# GymVault Frontend UI Current State

Snapshot date: 2026-09-03

This file documents the current frontend UI before the planned full redesign. It is meant to be the baseline checklist for the next design pass, so every current screen, navigation surface, button group, modal style, loading state, animation pattern, and functional area is described in one place.

## 1. Frontend Stack And Entry Points

### Technology

- React 19.2 with Vite.
- Tailwind CSS 4 through `frontend/src/index.css`.
- Axios for API calls.
- Lucide React for almost all icons.
- Recharts for dashboard, finance, attendance, and insights charts.
- QR rendering through `qrcode.react` in payment/member flows.
- Capacitor/native helpers are present for Android/iOS behavior and auth handoff.

### Main Files

- `frontend/src/main.jsx` mounts the React app.
- `frontend/src/App.jsx` owns the app shell, auth routing, navigation, lazy page loading, toasts, confirmation modal, subscription lock overlay, branch selection, native auth bootstrap, and public gym route handling.
- `frontend/src/index.css` owns global theme tokens, safe-area layout variables, modal shell sizing, typography, motion reduction, mobile nav spacing, and app-level visual variables.

### Current Visual Identity

- The owner/admin app uses a polished SaaS dashboard look: light surface cards, glass blur, soft shadows, rounded 16-28px panels, and saturated accent colors.
- Primary accent is indigo/purple, used in navigation, selected states, hero gradients, buttons, and some smart/AI cards.
- Operational states use semantic colors:
  - Emerald for active, paid, success, accepted, growth.
  - Rose/red for danger, expired, failed, suspicious, delete.
  - Amber/orange for warnings, unpaid, follow-up, pending.
  - Slate for neutral, disabled, secondary text.
  - Cyan/sky for info, frozen, QR/self-service attendance.
- Typography uses Manrope for body and Sora for headings/display.
- Cards frequently use `bg-white`, `bg-white/80`, `backdrop-blur`, and border opacity for a glass style.
- Buttons commonly use `font-black`, uppercase labels, tracking, rounded corners, hover opacity/color shifts, and `active:scale-95`.

## 2. Global Layout System

### App Shell

The app shell is fixed to the viewport and relies on internal scroll containers rather than normal document scroll. Global CSS intentionally avoids body min-height because the shell is fixed and mobile payment/native browser flows can otherwise shift the whole app.

Core layout behavior:

- Full-height shell uses CSS variables such as `--app-viewport-height`, `--safe-area-top`, `--safe-area-bottom`, `--mobile-nav-height`, and `--app-bottom-ui-offset`.
- App header uses a translucent white background with `backdrop-filter: blur(28px)`.
- Main page content scrolls inside the app shell.
- Mobile content receives extra bottom padding so the fixed bottom nav does not cover controls.
- When a modal opens, `app-modal-open` adjusts the bottom UI offset.
- Keyboard-open state adjusts modal and input-safe spacing.

### Desktop Navigation

The owner dashboard exposes the primary product areas through the app shell navigation:

- Dashboard
- Members
- Leads
- Growth
- Plans
- Payments
- Attendance
- Classes
- Insights
- Settings

Additional page entries are available through secondary navigation flows:

- Staff Dashboard
- Help & Support
- RFID Setup
- Public Gym Page
- Member Self Service Hub

Access is permission-gated in `App.jsx`:

- Members and Leads require members read access.
- Payments requires payments read access.
- Attendance and Classes require attendance read access.
- Insights requires insights read access.
- Growth, RFID Setup, and Settings are owner-only.
- Help & Support requires support read access.

### Mobile Navigation

The current mobile navigation is a fixed bottom pill bar.

Primary mobile nav items:

- Dashboard
- Members
- Plans
- Payments

Behavior and design:

- Height is controlled by `--mobile-nav-height`, currently 68px.
- The nav sits above the safe-area bottom inset.
- Active nav item has a moving/sliding indicator.
- The active indicator animates with an elastic cubic-bezier transition.
- Buttons are touch-sized and show icon plus label.
- Secondary items are available through a More menu.
- The More menu behaves like a compact mobile sheet, with hidden nav items as extra buttons.
- Page chunks are prefetched on navigation intent where possible.

### Branch Scope Bar

Shared component: `frontend/src/components/OperationsBranchScopeBar.jsx`.

Purpose:

- Shows current operational branch scope.
- Lets owners switch between all branches and individual branches when more than one branch exists.
- Locks staff users to their assigned branch.

Visual/function details:

- Inline pill with Building icon.
- Uses a visually styled shell with a transparent native select placed above it.
- Owner mode shows a ChevronDown icon.
- Loading mode shows LoaderCircle spinner and text `Loading branch...`.
- Staff/locked mode shows the active branch label with no editable select.
- Width is constrained on mobile so it does not crush page headers.

## 3. Global UI Systems

### Toast Notifications

Defined in `App.jsx`.

Variants:

- Success: emerald background with CheckCircle icon.
- Error: rose background with AlertCircle icon.
- Warning: amber background with AlertTriangle icon.

Behavior:

- Toasts slide in from the right.
- Auto-dismiss after around 4 seconds.
- Close button with X icon.
- Text is bold and compact.
- Toast card has rounded 16px corners and strong shadow.

### Confirmation Modal

Defined in `App.jsx`.

Purpose:

- Used for destructive and warning confirmations.

Visual/function details:

- Full-screen fixed backdrop with slate overlay and blur.
- Center white card with 28px radius.
- Top icon square changes by variant:
  - Danger uses rose styling.
  - Warning uses amber styling.
- Title is heavy black slate text.
- Message supports preserved whitespace.
- Primary confirm button is full width, uppercase, and colored by variant.
- Cancel button is secondary.
- Panel zooms in on open.

### Page Loader

File: `frontend/src/PageLoader.jsx`.

Current design:

- Branded loader with concentric rotating rings.
- Dumbbell-style center icon bobs subtly.
- Label is configurable.
- Used for full page load, route suspense, and major sub-panel load states.
- Centered and safe-area aware.

### Error Boundary

File: `frontend/src/PageErrorBoundary.jsx`.

Current design:

- Rose/red warning styling.
- Alert icon and friendly recovery message.
- Buttons for retrying the page or going back to dashboard.
- Reports client error details.
- Resets when route/page key changes.

### Suspension Overlay

File: `frontend/src/SuspensionOverlay.jsx`.

Purpose:

- Locks the app when subscription state requires renewal.

Current design:

- Red/rose vault lock look.
- Lock icon and pulsing ring treatment.
- Primary action: Renew Subscription.
- Secondary action: Logout.
- Security/trust footer copy with shield icon.

### Modal Shell Classes

Defined in `index.css`.

Common classes:

- `app-modal-shell`: fixed full-screen overlay, safe-area-aware padding, scrollable, animated fade-in.
- `app-modal-panel`: max-height constrained panel, flex column, scale-in animation.
- `app-modal-panel--wide`: wider modal for larger forms.
- `app-modal-panel--xl`: extra-wide modal.
- `app-modal-scroll`: inner scroll container for modal bodies.

These classes are important because many mobile payment and profile dialogs rely on them to avoid content getting trapped under the keyboard or bottom nav.

## 4. Authentication And Public Entry Screens

### Login Page

File: `frontend/src/LoginPage.jsx`.

Purpose:

- Owner/staff login.
- Member self-service login through QR or member credentials.
- Google OAuth/native auth handoff.
- Password reset flow.

Layout:

- Dark, premium login screen.
- Split-panel desktop presentation with brand/stat visual content on one side and login form on the other.
- Mobile collapses to stacked form-first layout.
- Uses saturated indigo/purple glow accents and dark slate surfaces.

Functional areas:

- Owner/member portal mode switching.
- Email/phone and password inputs.
- Google sign-in button.
- Member QR login modal.
- Camera-based QR scanner modal.
- Password reset modal with OTP flow.
- Permission pre-checks for camera/location where needed.

Buttons and actions:

- Sign In / Continue button with loading spinner and text such as `Preparing...`.
- Google/social button.
- Forgot password.
- Member QR scan/open buttons.
- OTP resend button.
- Password update button.
- Close buttons inside modals.

States:

- Loading/authenticating state disables controls.
- Camera permission states show user-facing instructions.
- Errors display inline or through toast/error state.
- Member portal restore can use stored hints.

Current animations:

- Spinner in submit buttons.
- Modal fade/zoom.
- Dark radial background and subtle glow movement.

### Signup Page

File: `frontend/src/SignupPage.jsx`.

Purpose:

- Gym owner onboarding and trial signup.

Layout:

- Multi-step signup experience.
- Plan cards for Basic, Growth, and Pro style plans.
- Light/dark theme objects exist in the component.
- Progress dots show stage movement.

Functional areas:

- Gym/owner details.
- Plan selection.
- Password setup.
- 14-day trial messaging.
- Password strength meter.
- Terms/legal agreement links.

Buttons and actions:

- Choose/select plan cards.
- Continue/submit signup.
- Toggle password visibility where available.
- Back navigation between steps.

States:

- Password strength ranges from weak to strong.
- Form validation and submission loading.
- Plan selection visually highlights the active plan.

Current design:

- Rounded cards, gradient plan accents, dense but friendly onboarding layout.
- Strong use of indigo, purple, green, and slate.

### Super Admin Login

File: `frontend/src/SuperAdminLogin.jsx`.

Purpose:

- HQ/master login screen.

Layout and design:

- Red/gold command-center visual language.
- Dark full-screen panel.
- Shield/security icon treatment.
- Radial gradient background.

Buttons and states:

- Password submit button.
- Error messaging for incorrect master password.
- Loading state while authenticating.

### Legal Page

File: `frontend/src/LegalPage.jsx`.

Purpose:

- Terms of service and privacy policy display.

Layout:

- Documentation-style page.
- Terms and privacy sections are presented as readable blocks.
- Versions are tracked by constants.
- Responsive layout for mobile and desktop.

Buttons/actions:

- Back/navigation action when launched from auth or app context.
- Section scrolling through normal page flow.

## 5. Owner Dashboard Page

Files:

- `frontend/src/DashboardPage.jsx`
- `frontend/src/dashboard/DashboardPageView.jsx`
- `frontend/src/dashboard/DashboardPageModals.jsx`
- `frontend/src/dashboard/dashboardPageShared.jsx`
- `frontend/src/dashboard/useDashboardPageController.js`

Purpose:

- Main operational homepage for gym owners and staff.
- Summarizes members, revenue, renewals, attendance, automations, and urgent work.

Architecture:

- Thin `DashboardPage.jsx` wraps controller, view, and modals.
- Controller handles data loading, derived metrics, actions, and modal state.
- View handles visible layout.
- Modals are separated into a dedicated file.

Main layout:

- Header/greeting area.
- Hero KPI cards.
- Smart Tips panel.
- Need Attention panel.
- Desk Pulse/Todays Overview panel on desktop.
- Action shortcuts for common desk tasks.

Hero KPI cards:

- Members count.
- Active revenue.
- Renewals due.
- Unpaid collections.
- Attendance/check-in signals where available.

KPI card design:

- White/glass cards.
- Colored icon squares.
- Animated count-up values.
- Sub-labels and small trend hints.
- Hover lift/glow treatment.
- Cards cascade into view with `cardCascade` animation.

Smart Tips panel:

- Gradient border using indigo, purple, and pink.
- Inner white rounded panel.
- Sparkles icon in gradient square.
- Shows automation counts such as sent today, runs, 7-day runs, 7-day reach, and possible recovery value.
- Lists up to 3 recommendation cards.
- Each recommendation has tip number, urgency badge, title, reason, possible gain, and confidence percentage.
- Empty/low-activity state has a dashed button prompting the user to send the first message.

Need Attention panel:

- Header with ShieldAlert icon.
- Shows urgent count.
- List of action rows from dashboard intelligence.
- Each row contains priority badge, count, title, impact amount, urgency, and CTA button.
- CTA navigates to the right page/action, such as members, payments, broadcast, or setup.
- Empty state shows CheckCircle and `Everything looks good!`.
- If setup is incomplete, it shows a Finish Setup button.

Desktop Desk Pulse panel:

- Hidden on smaller mobile layouts.
- Uses an AreaChart for revenue trend.
- Shows average/day, best day, check-ins, pending dues, and recommendation prompt.
- Has subtle background glows and glass card styling.

Dashboard action/modals:

- Add Member modal.
- Payment modal.
- Broadcast modal.
- Staff task modal.
- Member insights modal.

Modal behavior:

- Backdrop blur.
- Rounded large panels.
- Header/body/footer separation.
- Loading/submitting states in buttons.
- Payment modal supports UPI/Razorpay style collection context.
- Broadcast modal supports WhatsApp template/audience preview behavior.

Current dashboard animations:

- Cascading card entrance.
- Count-up metrics.
- Hover background and border transitions.
- Spinner on refresh/async actions.

## 6. Members Page

File: `frontend/src/MembersPage.jsx`.

Purpose:

- Member CRM and lifecycle workspace.
- Add, activate, edit, freeze, cancel, delete, search, filter, message, collect payments, view documents, and manage individual member state.

Main layout:

- Header with title and action buttons.
- Search field.
- Filter tabs.
- Desktop table view.
- Mobile card/list view.
- Pagination controls.
- Lifecycle/details drawer and multiple modals.

Filter tabs:

- All
- Active
- Unpaid
- Inactive
- Expired
- Expiring Soon

Filter design:

- Pill buttons with counts.
- Active filter receives stronger background/color.
- Status colors match semantic member state.

Member list/table content:

- Select checkbox.
- Avatar or initials.
- Name and phone.
- Email.
- Status badge.
- Plan/membership info.
- Joining date/last visit/expiry date.
- Days left badge.
- Action buttons for view/details, edit, activate/payment, WhatsApp, freeze/cancel/delete depending on state and permissions.

Avatar design:

- `GradientAvatar` generates initials.
- Multiple fallback gradient combinations.
- Uploaded profile image is shown when present.

Important modals/drawers:

- Add member modal.
- Activate plan modal.
- Edit member modal.
- Member details/lifecycle drawer.
- Freeze modal.
- Cancel membership modal.
- Reminder modal.
- Waiver modal.
- Success modal after member creation/activation.
- Payment/collection QR/link panel inside activation/due flows.

Lifecycle drawer:

- Uses drawer tab state such as profile and other lifecycle areas.
- Loads member-specific details when opened.
- Handles onboarding documents, payments, notes, and lifecycle status.

Member add/edit forms:

- Name, phone, email, gender, DOB, address, emergency contact, medical notes, plan fields, and profile photo where available.
- Uses rounded inputs with slate backgrounds.
- Buttons show loading text while saving.

Payment activation flow:

- Can create Razorpay payment links where configured.
- Can show direct UPI collection fallback.
- QR code card includes amount, merchant, link copy/open/check status buttons.
- Payment status can be checked manually and polled.
- Success modal offers receipt download.

WhatsApp reminder flow:

- Preview before sending.
- Blocks when provider/template configuration is not ready.
- Summary toast after send.

Waiver flow:

- Displays legal/waiver content.
- Can generate/download rendered waiver output.

Loading states:

- Skeleton rows for table body.
- Avatar and cell placeholders use `animate-pulse`.
- Data snapshots are used so page feels quicker when returning.

Current design:

- Dense operations table on desktop.
- Softer stacked cards on mobile.
- White card panels, slate text, semantic status badges.
- Large rounded success modal with dark emerald gradient after important completions.

## 7. Payments Page

File: `frontend/src/PaymentsPage.jsx`.

Purpose:

- Finance workspace for membership payments, dues, collections, finance analytics, payroll, expenses, POS products, POS bundles, and sales checkout.

Main layout:

- Header and finance summary.
- Stats cards for revenue, today revenue, pending dues, and related payment metrics.
- Filter/search controls.
- Multiple finance sections/tabs.
- Tables and cards for ledger, payroll, expenses, and POS.

Core sections:

- Payment overview.
- Ledger/payment history.
- Finance overview and charts.
- Payroll.
- Expenses.
- POS products and checkout.

Stats cards:

- Use DollarSign/CreditCard-style icons.
- Animated count-up for total revenue, today revenue, and pending dues.
- Date range filters can change displayed stats.

Ledger table:

- Date.
- Member.
- Plan.
- Amount paid.
- Amount due.
- Payment mode.
- Status badge.
- Transaction/invoice reference.
- Actions such as edit, delete, collect due, send reminder, receipt/invoice actions depending on permissions and state.

Filters:

- Status filter dropdown.
- Search input.
- Date range filtering.
- Pagination for ledger entries.

Payment/due modals:

- Add/edit payment form.
- Due collection modal.
- Razorpay payment link context.
- Direct UPI fallback card.
- Check status, copy link, open link, dismiss actions.

Payroll area:

- Tracks staff salary entries.
- Statuses include pending approval, approved, paid, rejected.
- Payout routes include UPI intent, bank transfer, and cash.
- Captures pay period, gross/net, deductions, payout reference, notes, and WhatsApp delivery state.
- Status colors follow semantic badges.

Expenses area:

- Expense form for category, vendor, description, amount, bill date, payment mode.
- Expense list/table with edit/delete style actions.

POS area:

- Product categories include all, supplement, beverage, bundle, service, merchandise, accessory, and other.
- Product form supports name, category, price, cost price, stock, stock tracking, bundle components, service/non-stock items, and active/inactive state.
- POS search and category filter narrow the product grid.
- Cart lets owner add/remove items and adjust quantities.
- Checkout captures member, payment mode, and notes.
- Bundle stock is derived from components.
- Checkout decrements bundle components when stock tracking is active.

Current design:

- Finance page is one of the densest app pages.
- White card surfaces, summary metric cards, badge-heavy tables, and multiple compact forms.
- POS grid uses product cards and small command buttons.
- Payment collection surfaces reuse the QR/link design language from member flows.

Loading/error states:

- Skeleton payment rows.
- Loading buttons and spinners.
- Toast errors for API failures.
- Page state snapshots for faster return navigation.

## 8. Attendance Page

File: `frontend/src/AttendancePage.jsx`.

Purpose:

- Check-in operations, attendance records, suspicious visit detection, access policies, peak-hour analytics, RFID entry, and attendance reminders.

Main layout:

- Attendance hub with internal tabs.
- Branch scope support.
- Summary stats and check-in operation areas.
- Data tables for records and policies.
- Chart panels for peak hours.

Tabs/sections:

- Check-In Methods.
- Check-In Records.
- Attendance Policies.
- Peak Hours.
- Leaderboard.

Check-in methods:

- Staff/manual check-in.
- QR check-in.
- Self/mobile check-in.
- RFID check-in.

Method design:

- Each method is represented as a card or tab-like option with icon, label, description, and color theme.
- Method badges use semantic colors:
  - Staff: indigo.
  - QR: emerald.
  - Self: sky.
  - RFID: rose.

Check-in operations:

- Search member by name/phone.
- Select member result.
- Trigger check-in.
- Generate/copy QR token.
- Open RFID setup when needed.
- Toast success or error after check-in attempt.

Records table:

- Member.
- Date/time.
- Method.
- Status.
- Branch/context.
- Suspicious indicator where applicable.
- Search and date filters.
- Pagination.

Suspicious attendance UI:

- Visits like repeated same-day entries can be marked suspicious by backend logic.
- UI shows alert icon/badge on suspicious rows.
- Owner notification is supported by backend automation/notification flow.

Policies area:

- Policy modal for owners.
- Select plan.
- Allowed days using checkbox buttons.
- Time slots.
- Daily visit limit.
- Freeze/access enforcement toggles.
- Existing policies table with edit/delete controls.

Peak hours:

- Uses Recharts BarChart.
- Time range buttons such as week/month/quarter style views.
- Shows hourly distribution for crowding insight.

Leaderboard:

- Shows top members by check-ins.
- Member avatar/name and check-in count.

Current design:

- Operational, tabbed dashboard style.
- Light panels with color-coded status and method badges.
- Uses count-up stats and chart containers.
- QR modal uses code/token copy behavior.

## 9. Classes Page

File: `frontend/src/ClassesPage.jsx`.

Purpose:

- Manage class types, scheduled sessions, repeat sessions, bookings, waitlists, member check-ins for classes, and trainer/class capacity data.

Main layout:

- Class management header.
- Internal tabs for class types, sessions, and bookings.
- Cards for class types.
- Tables/lists for sessions and member bookings.
- Modals for type/session create and edit.

Class type form:

- Title.
- Category.
- Trainer/default trainer.
- Capacity.
- Duration.
- Location.
- Color theme.
- Active toggle.

Color themes:

- Indigo.
- Emerald.
- Amber.
- Rose.
- Cyan.
- Slate.

Class type cards:

- Theme-colored icon/background.
- Class name and category.
- Trainer.
- Capacity/duration/location.
- Active/inactive status.
- Edit/delete buttons when allowed.

Session form:

- Class type.
- Start date/time.
- End or duration.
- Trainer override.
- Capacity override.
- Location override.
- Repeat mode and repeat day selector.
- Status controls.

Session statuses:

- Scheduled.
- Completed.
- Cancelled.

Booking statuses:

- Booked.
- Waitlisted.
- Checked-in.
- Cancelled.

Booking management:

- View member, class, date, trainer, status.
- Owner/staff can change booking status or manage booking records depending on permissions.
- Capacity/waitlist presentation communicates availability.

Current design:

- Clean white management panels.
- Color theme system is visible and consistent.
- Modals use app modal shell and rounded panels.
- Repeat day controls are compact pills/check buttons.

## 10. Leads Page

File: `frontend/src/LeadsPage.jsx`.

Purpose:

- Sales CRM for prospects, trial bookings, follow-ups, WhatsApp conversations, lead conversion, and source tracking.

Main layout:

- Header with Add Lead button.
- Search input.
- Status filter tabs.
- Lead list/table/cards.
- Pagination.
- Lead form modal.
- Chat/conversation modal.

Status tabs:

- All.
- New.
- Contacted.
- Follow Up.
- Trial Booked.
- Won.
- Lost.

Lead card/table content:

- Full name.
- Phone.
- Email when present.
- Status badge.
- Priority badge.
- Source/source detail.
- Next follow-up date/time.
- Trial date/time.
- Notes preview.
- WhatsApp thread count/last delivery state where available.

Status colors:

- New: sky.
- Contacted: indigo.
- Follow Up: amber.
- Trial Booked: emerald.
- Won: violet/emerald style.
- Lost: rose.

Priority colors:

- Low: slate.
- Medium: amber.
- High: rose.

Main actions:

- Add lead.
- Edit lead.
- Delete lead.
- Call lead.
- Open WhatsApp chat.
- Convert lead to member.
- Mark status updates.

Lead form fields:

- Full name.
- Phone.
- Email.
- Source.
- Status.
- Priority.
- Follow-up date/time.
- Trial date/time.
- Notes.
- Lost reason when lead is lost.

Chat modal:

- Displays thread-like conversation blocks from automated and manual notes.
- Shows delivery/log status labels such as queued or received.
- Can send or open WhatsApp depending on integration path.

Current design:

- CRM-style compact list.
- Heavy use of status badges, follow-up warnings, and action buttons.
- Modals follow the same rounded app modal style.

## 11. Growth Page

File: `frontend/src/GrowthPage.jsx`.

Purpose:

- Owner Growth OS workspace for public sales funnel, website widget, AI front desk, local SEO/reputation, referrals, review requests, payment recovery/dunning, source attribution, and unified inbox.

Main layout:

- Header explaining growth tools.
- Metric cards.
- Public Sales Funnel panel.
- Website widget snippet panel.
- Local SEO and reputation settings.
- Unified Inbox panel.
- Autopay and recovery section.
- Review engine section.
- Referral engine section.
- Source ROI/lead attribution panel.

Public profile settings:

- Public slug.
- Headline.
- Description.
- Trial CTA.
- Offer text.
- Support WhatsApp/contact-style settings from gym profile.

Local SEO settings:

- SEO title.
- Meta description.
- Google Business URL.
- Primary area.
- Keywords.

Referral settings:

- Enabled toggle.
- Reward text.
- Reward value.
- Terms.

Review settings:

- Enabled toggle.
- Google review URL.
- Minimum check-ins trigger.
- Feedback/review prompt text.

Recurring billing/recovery settings:

- Enabled toggle.
- Provider value, currently Razorpay-style config.
- Retry days.
- Member update link text.
- Lock access after days.

Metric cards:

- Icon square.
- Label.
- Value.
- Hint text.
- Accent color variants.

Buttons and actions:

- Save Settings.
- Copy public page link.
- Copy widget snippet.
- Run payment recovery/dunning.
- Request reviews.
- Generate referral codes.
- Navigate to Leads/Payments where relevant.

Unified inbox:

- Combines open leads, due/inactive member signals, and WhatsApp delivery/log signals.
- Gives owner a single view of growth-related follow-up.

Current design:

- White management panels on light dashboard background.
- Indigo accent for primary action.
- Toggle rows with animated switch dot.
- Dense form fields in grids.
- Practical admin tooling style rather than marketing page style.

Important implementation note:

- Dunning/review/referral flows currently queue and track workflows.
- Live WhatsApp sending for these specific flows still depends on MSG91 approved template setup.
- True autopay execution still depends on provider mandate integration.

## 12. Plans Page

File: `frontend/src/PlansPage.jsx`.

Purpose:

- Create, edit, delete, display, and analyze membership plans.

Main layout:

- Header with Add Plan action.
- Plan grid/list.
- Empty state when no plans exist.
- Add/edit plan modal.
- Analytics modal for plan performance.

Plan card content:

- Plan name.
- Price.
- Duration.
- Features list.
- Discount percentage and validity where configured.
- Popular badge when enabled.
- Color theme marker.
- Advanced access details when present.

Plan form fields:

- Name.
- Price.
- Duration days/months.
- Features text area.
- Color theme picker.
- Popular toggle.
- Discount percent.
- Discount valid until.
- Joining fee.
- Freeze days.
- Transfer fee.
- Access hours.
- Guest passes.
- Renewal policy.
- Class eligibility.

Plan actions:

- Add plan.
- Edit plan.
- Delete plan with confirm.
- View analytics.

Analytics modal:

- Shows plan name.
- Revenue trend.
- Subscriber growth.
- Popular period/usage signals where available.

Current design:

- Pricing-card style.
- Color themes and popular badge make cards visually distinct.
- Forms are practical admin forms with rounded controls.

## 13. Insights Page

File: `frontend/src/InsightsPage.jsx`.

Purpose:

- Analytics dashboard for revenue, members, retention, churn/risk, attendance, and branch/franchise-level reporting.

Main layout:

- Header with description.
- Internal tabs such as revenue-focused and other analytics views.
- KPI cards.
- Charts.
- Risk/member lists.
- Branch/franchise summary where super admin/branch context applies.

KPI cards:

- Total revenue.
- ARPU.
- Lost revenue.
- Active members.
- Retention percentage.
- Churn percentage.
- Expiring soon.
- Revenue at risk.

Charts:

- AreaChart for revenue trend.
- BarChart for attendance/plan/other distributions.
- Custom tooltip with dark slate background.
- SafeResponsiveContainer protects Recharts from rendering before dimensions exist.

Risk lists:

- Expiring members.
- Inactive members.
- Member avatar/name.
- Days left or inactivity context.
- Reminder/send action paths where available.

Franchise/branch view:

- Branch summary cards.
- Totals by branch count, members, membership revenue, POS revenue.
- Branch table with individual metrics.

Current design:

- Analytics SaaS surface with white cards.
- Count-up values.
- Strong chart emphasis.
- Indico/emerald/rose semantic metric colors.

## 14. Settings Page

File: `frontend/src/SettingsPage.jsx`.

Purpose:

- Central configuration for gym account, staff, billing, integrations, data, preferences, automation, reports, and danger-zone operations.

Main layout:

- Left/grouped tab navigation.
- Main settings panel for selected tab.
- Cards and forms grouped by category.
- Many settings load/save actions.

Tab groups:

- Personal & Business.
- System.
- Customization.
- Advanced.
- Danger.

Primary tabs/areas:

- Account & Business.
- Staff & Roles.
- Billing & Subscriptions.
- Integrations.
- Data & Backup.
- Preferences.
- Interface Preferences.
- Automation.
- Report Settings.
- Danger Zone.

Account/business settings:

- Gym name.
- Owner name.
- Phone.
- Email.
- Address.
- City.
- Logo upload.
- Bank/payment details.
- Receipt/tax-related fields.

Staff and roles:

- Staff table.
- Add staff form.
- Edit/block/unblock style actions.
- Roles include Manager, Reception, Trainer, Worker, Cleaner, Accountant, Staff.
- Status badges show active/blocked states.

Billing/subscription:

- Current platform plan.
- Billing cycle.
- Price.
- Validity.
- Feature list.
- Upgrade/change plan buttons.
- Addon cards for WhatsApp, staff, members, branches, and similar platform features.
- Invoice history.

Integrations:

- MSG91/WhatsApp setup.
- Razorpay setup.
- Google/OAuth style integration settings.
- Provider readiness and status indicators.
- Template sync and messaging settings where available.

Automation tab:

- Owner/staff automation enable toggles.
- Member push enable toggle.
- WhatsApp autopilot toggle.
- Owner morning digest toggle.
- Revenue leakage detector toggle.
- Staff task autopilot toggle.
- Daily WhatsApp limit.
- Quiet hour start/end fields.
- Morning/afternoon/evening slot toggles.
- Daily slot distribution and limits.
- Template controls.

Interface preferences:

- Theme/density/layout-related controls.
- Saves preferences locally and applies root CSS classes.
- Compact UI mode affects header height and content padding.
- Motion reduction can be applied globally.

Danger zone:

- Destructive actions are placed separately.
- Uses confirmation modal patterns.
- Buttons use danger color language.

Current design:

- Large admin configuration surface.
- Left navigation plus right detail pane.
- Heavy use of grouped cards, toggle switches, and compact labels.
- Practical dense forms designed for repeated owner use.

## 15. Help And Support Page

File: `frontend/src/HelpSupportPage.jsx`.

Purpose:

- In-app help center with quick FAQs, support tickets, and AI-style support chat.

Main layout:

- Quick problem grid.
- Support ticket list.
- Chat panel.
- Contact/support information.

Quick problem buttons:

- How do I add a member?
- Staff login not working.
- Check-in is not working.
- I need my billing invoice.
- How to send WhatsApp messages.
- How to manage leads.
- How to create a plan.
- Reset staff password.

Support ticket list:

- Ticket ID.
- Subject.
- Status badge.
- Priority badge.
- Assigned-to information.
- Created date.
- Actions to open/resolve/close depending on state.

Chat panel:

- Role dialog region.
- Message list.
- Input and send button.
- Uses fallback replies for common support questions.
- Scrollable panel with fixed max height based on viewport.

Current design:

- Help center style with cards and support badges.
- Status badge colors:
  - Open: amber.
  - Resolved: emerald.
  - Closed: slate.
  - High/critical priority: rose.

## 16. RFID Setup Page

File: `frontend/src/RfidSetupPage.jsx`.

Purpose:

- Manage RFID devices/readers, bridge simulator commands, event logs, member tag pairing, and health status.

Main layout:

- Header with back/navigation action.
- Device list/cards.
- Add/edit reader form.
- Event log table/list.
- Member tag pairing controls.
- System health area.

Reader cards:

- Reader name.
- Serial.
- Location.
- Status.
- Shared secret shown masked.
- Last heartbeat as relative time.
- Actions: edit, delete, copy command, test.

Simulator command:

- Copyable command format for `node scripts/rfid-bridge-simulator.js` with API origin, serial, and key.

Event log:

- Timestamp.
- Tag serial.
- Event status.
- Member name when linked.
- Member status badge.

Event statuses:

- Accepted: emerald.
- Unknown Tag: amber.
- Rejected: rose.

Tag pairing:

- Search/select member.
- Enter tag ID.
- Pair action.
- Feedback through toast/status.

Current design:

- Owner-only utility page.
- Compact cards, command copy surfaces, and operational tables.

## 17. Staff Dashboard

File: `frontend/src/StaffDashboard.jsx`.

Purpose:

- Staff-facing operational dashboard for tasks, daily check-ins, member insights, and quick actions.

Main layout:

- Dark dashboard theme, visually distinct from the owner light dashboard.
- Todays tasks.
- Check-in stats.
- Member insights.
- Staff action cards.
- Broadcast widget.

Task cards:

- Priority badge.
- Category.
- Assignee avatar.
- Status.
- Photos/thumbnails.
- Due date/time.
- Action buttons to update or complete where permitted.

Priority colors:

- Urgent: rose.
- High: amber.
- Medium: white/slate.
- Low: emerald.

Task categories:

- Cleaning.
- Count & Audit.
- Maintenance.
- Inventory.
- Follow-up.
- Front Desk.
- Training.
- Other.

Current design:

- Dark cards with white/10 borders.
- White text with opacity tiers.
- Operational, high-contrast look.
- Quick actions use icon cards.

## 18. Super Admin Dashboard

File: `frontend/src/SuperAdminDashboard.jsx`.

Purpose:

- Platform HQ dashboard for GymVault administration across gyms, users, support, reports, system settings, logs, and danger operations.

Main tabs:

- Overview.
- Users.
- Support.
- Reports.
- System.
- Logs.
- Danger Zone.

Overview:

- Platform KPIs such as active gyms, total members, revenue, billing status, and support ticket signals.

Users tab:

- Gym directory table.
- Search.
- Sort/filter by status or plan.
- Pagination.
- Actions such as view, suspend, reset password, export.

Support tab:

- Master ticket queue.
- Assign, resolve, close workflows.

System tab:

- Platform automation settings.
- Message templates.
- Global preferences.

Logs tab:

- Platform event/log inspection.

Danger zone:

- Reset/maintenance/destructive platform controls.
- Uses red/danger styling and confirmation patterns.

Current design:

- Dark HQ style.
- Red/gold accent language.
- Dense admin tables and command surfaces.

## 19. Member Self-Service Hub

File: `frontend/src/MemberSelfServiceHub.jsx`.

Purpose:

- Member-facing portal for membership status, renewal, dues, class bookings, profile, documents, referral link, review prompt, and self-service payment.

Main design:

- Dark portal surface.
- Rounded 24-28px panels.
- White/5 cards and white/10 borders.
- Indigo/purple gradients for active navigation and payment surfaces.
- Text is white/slate with strong uppercase labels.

Tabs:

- Overview.
- Payments.
- Classes.
- Profile.

Tab design:

- Grid of rounded buttons.
- Active tab has indigo/purple translucent gradient.
- Icon plus label for each tab.

Overview tab:

- Member perks section.
- Referral code card.
- Review gym card.
- Membership status/days-left card.
- Renew membership section.
- Plan select.
- Renew Now button.
- Online payment disabled notice if gym has not enabled member collection.
- Collection card appears after renewal order/link creation.

Member perks actions:

- Copy referral link.
- Open review link.
- Book class.

Payments tab:

- Pending dues list.
- Pay/clear due action.
- Due collection QR/link panel.
- Payment history.
- Invoice/receipt opening through a generated print window.
- Check Razorpay link status where available.

Classes tab:

- Upcoming bookings.
- Bookable class schedule.
- Cancel booking action.
- Waitlist/booking status indicators.

Profile tab:

- Member avatar/photo.
- Profile fields: name, phone, email.
- Onboarding fields: emergency contact, gender, date of birth, address, blood group, medical notes.
- Profile photo upload/remove.
- Documents list and upload form.
- Document types: Aadhaar Card, PAN Card, Photo ID, Address Proof, Medical Certificate, Other.
- Delete document action.

Collection card design:

- Dark gradient payment panel.
- Dismiss X button.
- QR code in white rounded box.
- Merchant/collect-into box.
- Amount box.
- Razorpay actions: Open Link, Copy Link, Check Status.
- UPI fallback shows UPI reference and instructions.

Invoice window:

- Opens a new browser window.
- Printable invoice layout.
- Gym logo or initial tile.
- Invoice metadata cards.
- Table of payment description/reference/amount.
- Signature block.

Loading/error states:

- PageLoader for initial dashboard.
- NoticeBanner for success/warning/error inside the portal.
- Button loading text such as Checking or Saving.

## 20. Public Gym Page

File: `frontend/src/PublicGymPage.jsx`.

Route:

- `/g/:slug`

Purpose:

- Public, unauthenticated gym sales/trial page.
- Captures leads with UTM/referral attribution.
- Displays plans and upcoming classes.
- Provides AI front desk question flow.

Main layout:

- Public landing page outside authenticated app shell.
- Hero section with gym name/headline, city, and offer text.
- WhatsApp/contact button.
- Plan cards.
- Upcoming class cards.
- Trial lead form.
- Front desk assistant form/reply.

Lead form fields:

- Name.
- Phone.
- Email.
- Goal/message.
- Preferred trial date.
- UTM/referral values captured from URL where present.

Lead form actions:

- Submit trial request.
- Shows success or error state.
- Posts to public API endpoint.

AI front desk form:

- Visitor question input.
- Optional visitor phone/name context.
- Submit button sends question to public front desk endpoint.
- Reply shows answer/category/priority/suggested next action style data.

Current design:

- Lighter public page style, warmer than the internal dashboard.
- Clean sections, pricing cards, contact/action buttons.
- Designed as a lead-generation landing experience, not an admin surface.

## 21. Shared Components

### PaginationControls

File: `frontend/src/components/PaginationControls.jsx`.

Purpose:

- Shared pagination footer.

Behavior/details:

- Shows current item range and total.
- Previous/Next buttons.
- Current page and total pages.
- Boundary disabled states.
- Used by large list pages.

### SafeResponsiveContainer

File: `frontend/src/components/SafeResponsiveContainer.jsx`.

Purpose:

- Wraps Recharts ResponsiveContainer safely.

Behavior/details:

- Uses ResizeObserver-style measurement.
- Renders fallback while dimensions are unavailable.
- Prevents chart crashes or blank renders when parent is too small.

### Dashboard Shared Components

File: `frontend/src/dashboard/dashboardPageShared.jsx`.

Components and patterns:

- `Card`: shared dashboard glass/white card wrapper.
- `KPICard`: icon, label, value, optional click, animated count-up.
- `CustomTooltip`: dark tooltip for charts.
- `DashboardAnimationStyles`: keyframes for cascade, pulse, and shimmer effects.

## 22. Forms And Controls

### Text Inputs

Current pattern:

- Rounded 12-18px controls.
- Slate/white background.
- Medium or bold text.
- Focus border/ring, often indigo.
- On iOS, all inputs/selects/textareas are forced to 16px to avoid Safari zoom.

### Textareas

- Used for notes, descriptions, terms, medical notes, automation copy, SEO text, and support messages.
- Usually rounded with slate border.
- Often resize vertically or fixed rows.

### Selects

- Native select controls styled with rounded boxes.
- Some are visually hidden under custom shell elements, such as branch scope selector.
- Used for plan, status, priority, role, category, branch, payment mode, and date/status filters.

### Toggles

- Used heavily in Settings, Growth, Plans, Classes, and automation.
- Pill track with animated dot.
- On state usually emerald or indigo.
- Off state slate/gray.

### Checkbox/Pill Selectors

- Used for policy allowed days, repeat days, slot selection, feature selection, and bulk member selection.
- Often custom visual boxes with Check icon or active background.

### Date And Time Inputs

- Native date/time and datetime-local controls.
- Used for membership dates, follow-up dates, trial dates, payment dates, class sessions, and policy time slots.

### File Uploads

- Used for profile pictures, gym logo, member documents, task photos, and possibly signatures.
- Visual style generally uses dashed/rounded upload areas or preview cards.
- Selected images show preview thumbnails.

## 23. Tables, Lists, Cards, And Charts

### Tables

Common table design:

- White panel container.
- Header row with slate/gray uppercase labels.
- Body rows with hover background.
- Status badges inside cells.
- Right-aligned action buttons.
- Skeleton rows while loading.

Used heavily in:

- Members.
- Payments ledger.
- Payroll.
- Expenses.
- Leads.
- Attendance records.
- Attendance policies.
- Class sessions/bookings.
- Support tickets.
- Super admin directory/logs.

### Mobile Lists

Mobile usually replaces dense tables with stacked cards:

- Name/title at top.
- Secondary metadata lines.
- Status badge on the right.
- Compact action row.
- Larger tap areas than table buttons.

### Cards

Common card types:

- KPI cards.
- Plan cards.
- Class type cards.
- Product/POS cards.
- Task cards.
- Referral/review cards.
- Settings cards.
- Help topic cards.

Card visual language:

- Rounded 16-28px.
- White, slate, or dark translucent background.
- Thin borders.
- Hover color/translation for interactive cards.
- Icon square/circle near top-left.

### Charts

Chart library: Recharts.

Chart types currently used:

- AreaChart for revenue trends.
- BarChart for peak attendance, revenue distributions, and analytics.
- Tooltip with custom dark styling.
- Safe responsive wrapper to avoid dimension issues.

## 24. Current Animation System

### CSS/Keyframe Animations

Known patterns:

- `cardCascade`: cards enter from lower/blurred state to normal.
- Hero pulse/glow treatment in dashboard-like surfaces.
- Shimmer/skeleton motion for loading placeholders.
- Loader ring rotation and center icon bob.

### Tailwind Animation Utilities

Common usage:

- `animate-in fade-in` for overlays.
- `zoom-in-95` for modal panels.
- `slide-in-from-right` for toasts.
- `slide-in-from-bottom` for mobile sheets.
- `animate-spin` for refresh/load icons.
- `animate-pulse` for skeletons.

### Interaction Motion

- Buttons often use `transition-all` and `active:scale-95`.
- Cards use hover background, hover border, hover shadow, or small lift.
- Toggle dots animate between off/on positions.
- Mobile nav active indicator slides smoothly.
- Count-up hooks animate numeric metrics.

### Reduced Motion

Global CSS respects `prefers-reduced-motion`.

There is also a `gv-reduce-motion` root class that forces animation and transition durations near zero.

## 25. Loading, Empty, And Error States

### Loading

- Full-page loader through PageLoader.
- Route suspense loader.
- Table skeleton rows.
- Card skeletons/placeholders.
- Button spinners and loading labels.
- Page state snapshots avoid blank reloads on return navigation.

### Empty States

Examples:

- Dashboard Need Attention shows `Everything looks good!`.
- Smart Tips prompts user to send first message when no automation data exists.
- Plans can show no-plan empty state.
- Members/payments/leads tables show empty search/filter states.
- Public page can show no plans/classes when none are published.

### Errors

- Toast errors for API failures.
- Inline NoticeBanner in member portal.
- ErrorBoundary for fatal page errors.
- Field validation through required/pattern/title and page-specific validation checks.
- Suspended subscription overlay is a blocking account state rather than an error.

## 26. Responsive And Native Behavior

### Breakpoints

- Tailwind standard breakpoints are used.
- Custom desktop breakpoint is 1100px through `--breakpoint-desktop`.

### Mobile Rules

- Bottom nav is fixed.
- Content gets bottom safe padding.
- Tables become cards where implemented.
- Modals use safe-area padding and internal scrolling.
- Inputs are forced to 16px to avoid iOS zoom.
- Touch action is set to manipulation.

### Native App Considerations

- Native auth listener exists.
- Google/native auth handoff is supported.
- Camera permissions matter for QR scanning.
- UPI and WhatsApp links open external apps.
- Splash classes adjust root background during native splash/launch state.

## 27. Redesign Baseline Notes

These are the functional surfaces that must be preserved during the redesign:

- Auth routing: owner/staff/member/super-admin/public page must remain distinct.
- Permission gating by page and role.
- Branch scope selector behavior.
- Mobile bottom navigation or replacement navigation must keep all pages reachable.
- Toast, confirm modal, error boundary, loader, and suspension overlay.
- Dashboard KPIs, Smart Tips, Need Attention, Desk Pulse, and modals.
- Members filters, lifecycle drawer, add/edit/activate/freeze/cancel/reminder/waiver/payment flows.
- Payments ledger, finance analytics, due collection, payroll, expenses, POS products/bundles/services, checkout.
- Attendance methods, QR/RFID/self/staff check-in, records, suspicious badges, policies, peak hours, leaderboard.
- Classes class types, sessions, repeat scheduling, bookings, statuses, waitlists.
- Leads CRM statuses, follow-ups, trials, WhatsApp chat/thread, conversion.
- Growth public funnel settings, widget snippet, local SEO, inbox, dunning, review, referral, attribution.
- Plans CRUD, plan cards, advanced plan fields, analytics.
- Insights KPIs, charts, risk lists, franchise/branch view.
- Settings account/staff/billing/integrations/automation/preferences/data/danger zones.
- Help/support FAQs, tickets, chat, contact info.
- RFID devices, commands, event logs, pairing, health.
- Staff dashboard dark task/action surface.
- Super admin dark HQ surface.
- Member portal renewals, dues, profile, documents, classes, referrals, reviews.
- Public gym page lead capture, plan display, classes, WhatsApp contact, AI front desk.

## 28. Current UI Personality Summary

The current app feels like a feature-rich gym operations dashboard. It is practical, dense, and function-first, with a strong indigo/purple SaaS visual layer. It has many polished components already: animated KPIs, glass cards, mobile-safe modals, semantic badges, charts, QR/payment panels, and role-specific dashboards. The redesign can change the visual system completely, but it must retain the operational density and all current workflows because most pages are not simple static pages; they are active workspaces with data loading, permissions, modals, payment state, messaging state, and mobile/native constraints.