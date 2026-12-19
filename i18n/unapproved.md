# Persian copy awaiting owner approval

Persian strings drafted by an agent stay here until the owner signs them off (see README). Remove a
key from this list when it is approved.

## Cart (shop-page slice 15)

- `cart.errors.unavailable`, `cart.errors.max`, `cart.errors.full`, `cart.errors.storage`,
  `cart.errors.sizeMissing`
- `cart.counter`

## Cart dropdown and drawer (shop-page slice 16)

- every key under `cart.dropdown` (`price`, `count`, `size`, `priceChanged`, `reason.*`, `remove`,
  `decrease`, `increase`, `quantity`, `maxHint`, `subtotal`, `checkFailed`, `retry`, `help`)

## Add to cart (shop-page slice 17)

- `shop.perfume.addToCart`

## Profile shell (profile slice 3)

- every key under `profile` (`nav.label`, `sections.*`, `helper.*`, `error.*`, `loading`)

## Shell links (profile slice 4)

- `nav.addresses`

## Account page (profile slice 6)

- every key under `profile.account` (`givenName.*`, `familyName.*`, `phone.*`, `save`, `saved`, `saveFailed`, `errors.*`)
- `auth.signIn.context.account`

## Phone-change dialog (profile slice 8)

- every key under `profile.account.phoneChange` (the dialog reuses the sign-in copy under `auth.signIn` for the code, expired, too-many-attempts and transport states)

## Addresses page and form (profile slice 10)

- every key under `profile.addresses` (the list, the Edit and Remove actions and confirmation, the empty state, the address form, its limit and failure lines, and the field errors)

## Wallet page (profile slice 12)

- every key under `profile.wallet` (balance card, pending payments, transactions and their type labels, load errors)

## Top-up flow (profile slice 18)

- every key under `profile.wallet.topup` (the Add balance dialog and its limit, rate-limit, start-failed and network messages), `profile.wallet.continue` (Continue payment on a pending row) and `profile.wallet.result` (the message shown once after the bank returns: paid, not completed, under review, received after the time limit, link replaced, still pending, could not check)

## Favorites page (profile slice 20)

- every key under `profile.favorites` (loading, the list name, the empty state and its Browse the shop action, Remove and its per-row name, "No longer listed", the rollback toast, Show more and its failure line); the price line reuses `shop.catalog.card.fromPrice` and the red label `shop.catalog.card.unavailable`

## Admin Users list (admin Discounts, Users and Roles slice 9)

- every key under `admin.users` (search, filters, columns, badges, "Never signed in", the no-results and load-error copy); the Persian "خریدار" (Shopper) label is the glossary exception awaiting sign-off

## Admin user page (admin Discounts, Users and Roles slice 12)

- every new key under `admin.users`: `fields.*`, `errors.*`, `actions.*`, `detail.*` (user page, Account and Access cards, links, not-found and load-error copy), `dialogs.*` (Edit names, Disable, Enable and Remove admin access with the reason field, Make admin and Edit roles, New user and "Open that account") and `toast.*`

## Notification foundations (orders effort slice 2)

- The Persian copy in `shared/constants/notification-catalog.ts`: the eight customer SMS drafts
  (`SMS_TEMPLATES.*.copy.fa`) and the six admin attention drafts (`ATTENTION_TYPES.*.copy.fa`). The English
  drafts follow `.specs/notifications/spec.md`; attention English copy is also awaiting approval.

## Shop settings page (orders effort slice 3)

- every key under `admin.shopSettings` in `fa` and `en` (page alert, the Delivery, Gift wrap and Order
  tracking cards, errors, toasts).

## Cart page (orders effort slice 4)

- every key under `cart.page` in `fa` and `en` (Cart and Summary card titles, the "calculated at checkout" note, the free-delivery hint, Checkout, View cart, Browse the shop, and the two Checkout reason lines). The Persian is drafted by the implementer. Assumptions: the hint reads "Free delivery from X" once the estimated subtotal reaches the threshold (and for an empty subtotal) and "Add Y more" below it; closed ordering outranks the unavailable-items reason when both apply.

## Checkout page and live quote (orders effort slice 5)

- every key under `checkout` in `fa` and `en` (the cards, summary, discount field and its six rejection reasons, price-changed list, split block, notices and errors). The Persian is drafted by the implementer. Inferred: the gateway-limit and "too small" sentences (`checkout.errors.tooLarge` is the spec's; `tooSmall` is new), the free-delivery hints, "Packaging only. No message is included.", the 350 ms quote debounce, and the discount motion durations in `shared/utils/checkout-motion.ts`.

## Wallet-only order and the result card (orders effort slice 6)

- every new key under `checkout.notice` (the three spec sentences plus "wallet now covers the whole total"), `checkout.errors.openLimit|rateLimited|bank|failed` (only `openLimit` is the spec's) and `checkout.result` (title, tag, how it was paid, "Items · total", item line, View order, Continue shopping, the waiting and ended cards, not-found and load errors) in `fa` and `en`. The Persian is drafted by the implementer.

## Paying at the bank (orders effort slice 7)

- every new key under `checkout.result` in `fa` and `en`: `notStarted`, `notCompleted`, `underReview`, `replaced`, `tryAgain`, `continuePayment` and `continueErrors` (the spec's sentences split into a title and a body, "Pay by {time}", and the lines shown when Try again fails). The Persian is drafted by the implementer; `checkout.errors.bank` was removed.

## Pending orders: expiry, continue payment and cancel (orders effort slice 8)

- every new key under `checkout.result` in `fa` and `en`: `cancelOrder`, `cancelledAnnounce`, `cancelConfirm` (title, body, keep, confirm) and `cancelErrors` (`inProgress`, `notCancellable`, `failed`). The spec's sentences are "Cancel this order? Funds on hold go back to your wallet." (split into a title and a body) and "We're confirming a payment for this order. Try again in a minute."; the rest, and all the Persian, are drafted by the implementer.

## Profile orders (orders effort slice 9)

- every key under `profile.orders` and `profile.helper.orders` in `fa` and `en` (the state pills and payment labels, the card, the empty, no-match and error states, and every dialog section, transaction line, status date, action and error). The spec's sentences are used as written ("Order updates are texted to this number", "Updated by the shop on {date}", "Need help with this order?", "Any charge is returned automatically.", "This order changed. Here's its current status.", the cancellation lines); the rest, and all the Persian, are drafted by the implementer. Inferred: the "Image unavailable" placeholder wording, "Track your parcel", the bank row's "Payment at the bank" caption and "Status dates" heading.

## Admin Orders list (orders effort slice 10)

- every key under `admin.orders` and `admin.nav.counts.ordersNeedingAction` in `fa` and `en` (tabs, search, the State, Placed between and Flag filters, columns, state names, payment mixes, flags, empty and error states). The spec's wording is used where it gives any ("Needs action", "Nothing needs action", "No orders yet", "No orders match", "Wallet", "Bank", "Wallet + Bank", the flag names); the rest, and all the Persian, are drafted by the implementer.

## Admin order detail and fulfillment (orders effort slice 11)

- every key under `admin.orders.detail` and `admin.orders.slip` in `fa` and `en` (header, Next step lines, request panel, Items, Delivery with its history, Summary, Payment, Customer, Tracking, Timeline events and reasons, toasts, the ship, deliver, tracking and correction dialogs, the packing slip). The spec's sentences are used as written ("Paid gift wrap · {fee}. No message: gift messages aren't collected in v1.", "Pack the order and start processing", "Ship the parcel", "Waiting for delivery", "Nothing left to do", "Waiting for the shopper to pay", "Deadline passed. It expires on the next check.", "Complete the refund", "A cancellation request is waiting. Decide it first.", "Open request", "No new text is sent to the shopper.", "This order changed. Here's its current status.", "This order doesn't exist"); the rest, and all the Persian, are drafted by the implementer.

## Cancellation requests (orders effort slice 12)

- every key under `admin.cancellationRequests`, the new `admin.orders.detail.request` keys (status, decided by, rejection reason, Approve, Reject, the own-order sentence, the approve confirm, the reject dialog and its toasts), `admin.nav.counts.pendingCancellationRequests`, `profile.orders.dialog.cancellationForm` and `profile.orders.dialog.actions.requestCancellation|requestLimitNote|requestLimit` in `fa` and `en`. The spec's sentences are used as written ("Once sent, a request can't be withdrawn.", "Cancel order {number}? This can't be undone. The refund of {amount} is handled next.", "Another admin decided this request.", "Another admin must decide a request on your own order.", the reason labels, "No cancellation requests waiting", "No approved requests", "No rejected requests", "No requests match", "Contact the shop about this order"); the rest, and all the Persian, are drafted by the implementer. Inferred: the waiting-age format.

## Refund panel and wallet refunds (orders effort slice 13)

- every key under `admin.orders.detail.refund` in `fa` and `en` (the panel, both confirms, the status lines, the disabled-account warning, the own-order and no-permission sentences, the toasts). The spec's sentences are used as written ("Refund {payable total} Toman", "Refund to wallet", "Refund by bank transfer", "Credit {amount} to {name}'s wallet? The order becomes Refunded.", "This account is disabled; they can't use wallet funds until it's enabled."); the rest, and all the Persian, are drafted by the implementer.

## Bank-transfer refunds (orders effort slice 14)

- the new keys under `admin.orders.detail.refund` (details lines, Reveal, Hide, Copy, the revealed block, the permission note, Record transfer and its dialog, Switch to wallet refund and its confirm, the completed-by-bank line, toasts) and under `profile.orders.dialog` (`actions.addRefundDetails|changeRefundDetails`, `refundDetails`, `refundForm`) in `fa` and `en`. The spec's sentences are used as written ("Card number added {date}", "IBAN added {date}", "You don't have permission to see refund details.", "The card or account should be in your name. We never ask for your PIN, CVV or expiry date.", "Card number added on {date}", "IBAN added on {date}", Reveal, Copy, Record transfer, Switch to wallet refund); the rest, and all the Persian, are drafted by the implementer.

## Payment reconciliation (orders effort slice 15)

- every key under `admin.reconciliation` (tabs, filters, case types, columns, the low-risk group, bulk, toasts, the destination block, the Sheet with its six explanations, the form with its errors), the new `admin.orders.detail.reconciliation` keys, `admin.nav.counts.openReconciliationCases`, and under `profile.orders.dialog` the keys `returnForm`, `returnNote` and `actions.addReturnDetails|changeReturnDetails` in `fa` and `en`. The spec's sentences are used as written ("Payment reconciliation", "Needs review", "Likely returned automatically", "Nothing to review", "No resolved cases yet", "No cases match", "This case doesn't exist.", "Wait until this order ends (by {deadline}).", "Credit {amount} Toman to {name}'s wallet", "The shop confirmed your bank payment of {amount} Toman for this order and will return it.", "Add return details", the `unknown` explanation); the other five explanations, the bulk wording and the form hints are drafted by the implementer. The Persian is drafted by the implementer.

## Admin notification channels and settings (orders effort slice 16)

- every key under `admin.account.notifications` and `admin.shell.notificationSettings` in `fa` and `en`, and the reconciliation case-type labels used in external channel messages (`shared/utils/attention-message.ts`). The spec's sentences are used as written ("Your admin inbox always shows every notification you have access to.", "Send my notifications to Telegram", "Not connected", "Open the bot to connect", "Not available in this shop", "Temporarily unavailable since {time}. Your inbox still has everything.", "Message language", "Notification settings"); the rest, and all the Persian, are drafted by the implementer.

## Admin inbox (orders effort slice 17)

- every key under `admin.notifications` in `fa` and `en` (the bell label, Popover lines, Notifications page tabs, Type select labels, empty/error states, item menu). The spec's sentences are used as written ("Notifications, 3 unread", "Mark all as read", "View all", "Open", "Done", "Mark as read", "Mark as unread", "You're all caught up", "No notifications yet"); the rest, and all the Persian, are drafted by the implementer. The per-type titles (the Type select and the first line of a Telegram message) are in `shared/constants/notification-catalog.ts`, drafted by the implementer.

## Telegram bot (orders effort slice 18)

- everything the bot says in `shared/constants/telegram-copy.ts` (greeting, share button, replies, help, system messages, command descriptions, the Open in admin button) and the short attention-type titles in `shared/constants/notification-catalog.ts`, in `fa` and `en`. The spec's sentences are used as written ("You'll get admin notifications here. Choose what you get in Notification settings.", "This number can't receive admin notifications here.", "Please share your own contact with the button.", "Notifications stopped. Send /start to connect again.", "Connected", "Not connected", "Too many attempts. Try again later.", "This chat was disconnected because notifications were connected to another Telegram account.", "Admin notifications stopped for this chat.", "Open in admin"); the rest, and all the Persian, are drafted by the implementer.

## Audit log page (admin-audit-log)

Every Persian string under `admin.auditLog.*` is an agent draft awaiting owner approval:

- `actions.*` (the 61 action labels), `groups.*`, `outcome.*`, `actor.system`, `changes.count`, `reason`, `feedLabel`,
  `empty`, `loadError`, `retry`, `navLabel`, `previous`, `next`
- `details.*` (toggle, loading, error, retry, none, showAll, key, group, entity, requestId, noRequestId, from/value/added/removed,
  yes/no/empty, and `details.open.*`) and `fields.*`
- `sentences.*` (the 15 event sentences and their variants) and `targets.*`
- `filters.*` (search, group, actor, days, clear, noMatch, and `filters.chip.*`)

## Shop content: About, Contact and Messages (shop content effort; specs `about-page`, `contact-page`, `admin-shop-content`)

Registered when the specs were written (ticket "Shop content: specs and decision records"); every later build ticket adds the keys it creates to this section. All English wording is a draft and every Persian string is an agent draft awaiting owner approval. Planned key areas: `about.*`, `contact.*`, `admin.shopContent.*`, the footer and order-dialog contact keys, the `contact.message_waiting` inbox title and sentence, and the four Merchandising audit labels under `admin.auditLog.actions.*` (`shop_about.update`, `shop_contact.update`, `contact_message.mark_handled`, `contact_message.purge`).

- **About page (storefront):** the eyebrow "The house", the sticky body label (the eyebrow), the closing lead question, "Contact the shop", the unavailable view ("About is not available yet", "Back to home"), the error block and Retry, and the page title pattern "About | {shop name}".
- **Contact page (storefront):** the eyebrow "Get in touch", the lead "Send a message to the shop. Card details are never entered here.", the detail labels ("Email", "Phone", "Hours", "Address", "Follow"), "Open in maps", the form labels, the phone helper "A mobile number or a landline with its area code.", the counter, the signed-in note, the validation errors, the Send button, the success block ("Message sent", its line, "Send another message"), the rate-limited, too-fast and failed notices, the footnote, the accessible region heading, the order pre-fill line ("About order {number}: ") and the title pattern "Contact | {shop name}".
- **Footer and order dialog:** the footer Contact link, "Send a message", and "Need help with this order? Contact the shop" (existing English, now always shown).
- **Admin Shop content:** the page title "Shop content", the tab names, the status badges ("Published", "Not published yet", "Configured", "Not configured: the Contact page shows only the form"), the About publish note, "View page", "Last changed by {name}, {date}", "Someone else changed this", "Reload", "Saving…", the hero hint "Portrait photos work best", the maps helper "Shown only while an address is set for the visitor's language", the editor toolbar and link dialog texts, the duplicate-label and limit errors, the Messages table (columns, "Signed-in customer", "Personal details removed", "New ({n})", empty, filtered-empty and error states), the Sheet texts ("Mark as handled", the confirmation "Mark this message as handled? It moves to Handled and leaves every admin's inbox. This can't be undone.", "Personal details removed on {date}", "Personal details are removed 180 days after a message is handled.", "This message no longer exists", Copy) and the nav-badge accessible name.
- **Inbox and Telegram:** the type title "Contact message waiting" (fa «پیام تماس در انتظار پاسخ») and the sentence "A contact message is waiting for a reply." (fa «یک پیام تماس منتظر پاسخ است.»), used by the inbox and the generic Telegram alert.
- **Audit labels:** About page updated, Contact details updated, Contact message handled, Contact message details removed (and their Persian drafts in `.specs/admin-audit-log/spec.md`).

Added by the contact tickets so far: the `admin.auditLog.actions.shopAboutUpdate` label (fa «صفحهٔ درباره ما ویرایش شد») and the `admin.auditLog.actions.shopContactUpdate` label (fa «اطلاعات تماس ویرایش شد»), and the `contact.message_waiting` title and sentence in `shared/constants/notification-catalog.ts` (fa «پیام تماس در انتظار پاسخ» / «یک پیام تماس منتظر پاسخ است.»), both locales drafted.

Added by the Shop content admin page ticket: the whole `admin.shopContent` namespace in both locales (tab label, "Last changed by", "Someone else changed this" and its Reload and disabled-save texts, the discard dialog, field and limit errors, link-row labels and button names, the Contact card titles and descriptions, the Configured / Not configured badge, "View Persian page" and "View English page"). The Persian is drafted.

## Contact page (storefront; ticket "Public Contact page with a working form, footer link and order contact")

All English wording is a draft and every Persian string is an agent draft awaiting owner approval. Keys: `contact.page.*` (eyebrow "Get in touch", title "Contact", lead), `contact.details.*` (labels, "Open in maps", "Follow"), `contact.form.*` (region heading, field labels, phone helper, counter, signed-in note, the order line "About order {number}: ", Send, footnote, the field errors), `contact.form.success.*` ("Message sent", its line, "Send another message"), `contact.form.notices.*` (rate limited, too fast, failed), and `footer.contactSend` ("Send a message", the last line of the contact dialog).

## About page (storefront; ticket "Public About page")

All English wording is a draft and every Persian string is an agent draft awaiting owner approval. Keys: `about.page.*` (eyebrow "The house", title "About", the highlight index label), `about.bodyLabel` (the sticky body label, "The house"), `about.closing.*` (the lead question "Have a question about our perfumes?" and the link "Contact the shop"), `about.unavailable.*` ("About is not available yet" and its line "This page has not been published."; the "Back to home" link reuses `error.backHome`), and `about.error.*` ("We couldn’t load this page." and Retry).

## Messages tab (admin; ticket "Messages tab: browse and search contact messages")

All English wording is a draft and every Persian string is an agent draft awaiting owner approval. Keys: `admin.shopContent.tabs.messages` ("Messages"), `admin.shopContent.messages.*` (inner tabs "New" and "Handled", the label "New ({count})", the search label and placeholder, the table label "Contact messages", "Clear", the column names Sender, Message, Received and Handled, "Signed-in customer", "Personal details removed", the no-name handler line, the empty states "No messages waiting" and "No handled messages yet", the filtered-empty block, the load error) and `admin.nav.counts.newContactMessages` (the Shop content badge's accessible name, "{label}, {count} new messages").

## Message Sheet and Mark as handled (admin; ticket "Open and handle a contact message")

All English wording is a draft and every Persian string is an agent draft awaiting owner approval. Keys under `admin.shopContent.messages.sheet.*` (title, description, Sender, Phone, Copy, the copied and copy-failed toasts, Message, Account, Received, Language, "Handled by", "Mark as handled", "Personal details removed on {date}", the 180-day note, "This message no longer exists", the load error), `admin.shopContent.messages.confirm.*` (the confirmation "Mark this message as handled? It moves to Handled and leaves every admin's inbox. This can't be undone." and its buttons), `admin.shopContent.messages.toast.*`, and the audit label `admin.auditLog.actions.contactMessageMarkHandled` ("Contact message handled", fa «پیام تماس رسیدگی شد»).

## About tab (admin; ticket "About tab: excerpt, highlights, body editor and hero image")

All English wording is a draft and every Persian string is an agent draft awaiting owner approval. Keys: `admin.shopContent.tabs.about` ("About"), `admin.shopContent.errors.tooManyHighlights` and `.unsupportedContent`, and `admin.shopContent.about.*`: the title and description, the badges "Published" and "Not published yet" with the not-published note, the Save button with the line under it ("Saving publishes both languages at once. There are no drafts."), the published toast, the load error, the card titles and descriptions (Intro, Hero image, Highlights, Body), the hero hint "Portrait photos work best", the arch-preview caption and the unusable-image error, the highlight row labels, Add, Remove and move names, and the editor texts (toolbar name, the seven tool names, the link dialog title, description, address label, the inline link error, "Apply link" and "Remove link").

## Shop heading (filtered)

- every key under `shop.catalog.page.sentence` (the filtered heading sentence)

## Admin catalog import (preview slice)

- every key under `admin.importCatalog` except `title` (`intro`, `kinds.*`, `upload.*`, `checking.*`,
  `preview.*`, `errors.*`, `reasons.*`); the title, nav label and permission copy are quoted in the spec

## Admin catalog import (perfume preview slice)

- `admin.importCatalog.reasons.*` for the perfume codes (`perfume_identity_missing`, `slug_repeated_in_file`,
  `slug_exists`, `unknown_bottle_size`, `size_disabled_ignored`, `multiple_primary_images`, `primary_defaulted`,
  `duplicate_image_in_perfume`, `image_path_invalid`, `image_file_missing`, `reference_blocked`,
  `reference_unresolved`, `unreferenced_file`), and `admin.importCatalog.preview.*` additions (perfumes table,
  checklist, `requirements.*`, `fieldNames.*`, `status_*`, the Create button and its breakdown line, `ml`).
  The English wording is a draft; every Persian string is an agent draft awaiting owner approval.

## Admin catalog import (image decoding slice)

- `admin.importCatalog.reasons.image_unsupported_type | image_too_large | image_not_decodable | image_too_many_pixels | image_animated` and `admin.importCatalog.checking.images`. English is a draft; Persian is an agent draft awaiting owner approval.

## Admin catalog import (template slice)

- `admin.importCatalog.template.download` and `admin.importCatalog.how.*` ("How the file works" rules). English is a draft; Persian is an agent draft awaiting owner approval. The template's bilingual `_example` line and sample text are also drafts.

## Admin catalog import (template slice)

- `admin.importCatalog.template.download` and `admin.importCatalog.how.*` ("How the file works" rules). English is a draft; Persian is an agent draft awaiting owner approval. The template's bilingual `_example` line and sample text are also drafts.

## Admin catalog import (commit slice)

- `admin.importCatalog.creating.*`, `admin.importCatalog.results.*`, `admin.importCatalog.kinds.perfume`, `admin.importCatalog.reasons.commit_failed`, `admin.importCatalog.errors.import_file_changed | commitNetworkTitle | commitNetwork`, and the audit label `admin.auditLog.actions.catalogImport`. English is a draft (the audit label is quoted in the spec); Persian is an agent draft awaiting owner approval.

## Admin catalog import (Products empty-state slice)

- `admin.products.empty.import` («یا کاتالوگ را از یک فایل وارد کنید» is quoted in the spec; English likewise). Every other string of the feature is listed in the sections above: `admin.importCatalog` (title excepted), the audit label `admin.auditLog.actions.catalogImport`, and the template's bilingual `_example` text.

## Dedicated perfume page redesign

- `shop.perfume.page.breadcrumb`, `shop.perfume.page.quantity`, `shop.perfume.gallery.thumbs`

## Address province select

- `profile.addresses.form.provincePlaceholder` («انتخاب استان», "Choose a province" are quoted in the spec), `profile.addresses.form.provinceEmpty` and `admin.orders.detail.dialogs.correction.provincePlaceholder | provinceEmpty` (no-match line: «استانی پیدا نشد» / "No province matches"). Persian is an agent draft awaiting owner approval. The Persian and English province names themselves are drafts of the standard official names.

## Admin Dashboard (Needs attention slice)

- `admin.dashboard.*`: every string except the quoted ones ("Needs attention", "All caught up", "oldest 2 d" / "oldest 19 h", "Your role has no Dashboard modules. Your pages are in the menu.", "Updated HH:MM", "Refresh", "Couldn't load", "Retry"). Persian is an agent draft awaiting owner approval, including the module title «نیازمند توجه», the six row names, the age units and the no-modules message.

## Admin Dashboard (Sales summary slice)

- `admin.dashboard.modules.salesSummary`, `admin.dashboard.range.*`, `admin.dashboard.salesSummary.*`: every string except the quoted ones ("Sales summary", "Net sales", "Paid orders", "Average order value", "New", the six range names). Persian is an agent draft awaiting owner approval, including the module title «خلاصه فروش», the range menu label, the spoken change phrases and the save-failed toast.

## Admin Dashboard (Order pipeline and Payment health slice)

- `admin.dashboard.modules.orderPipeline | paymentHealth`, `admin.dashboard.orderPipeline.*`, `admin.dashboard.paymentHealth.*`: every string except the quoted ones ("Order pipeline", "Payment health", "No payments yet"). Persian is an agent draft awaiting owner approval, including the module titles «خط لوله سفارش‌ها» and «سلامت پرداخت», the figure labels, the hours and percentage-point units and the spoken change phrases. The state names reuse `admin.orders.states.*`.

## Admin Dashboard (Sales trend slice)

- `admin.dashboard.modules.salesTrend`, `admin.dashboard.salesTrend.*`: every string except the quoted ones ("Sales trend", "View as table", "so far", "No sales in this range yet", and the spoken summary pattern of the analytics spec). Persian is an agent draft awaiting owner approval, including the module title «روند فروش», «تا اینجا», the table toggle labels and the spoken summary.

## Admin Dashboard (Top perfumes, Customers, New accounts, Cancellations, Wallet, Discounts & promotions, Reviews slice)

- `admin.dashboard.modules.{topPerfumes,customers,newAccounts,cancellations,wallet,discountsPromotions,reviews}`, `admin.dashboard.{topPerfumes,customers,newAccounts,cancellations,wallet,discounts,reviews}.*`: every string except the quoted ones ("Top perfumes", "Customers", "New accounts", "Cancellations", "Wallet", "Discounts & promotions", "Reviews", "No perfumes sold in this range", "No low rankings"). Persian is an agent draft awaiting owner approval, including the module titles, the figure labels, the empty lines, the spoken sparkline summary and the pluralised bottle, redemption and review counts. The cancellation reasons reuse `profile.orders.dialog.cancellationForm.reasons.*`. The module hues and icons (trophy, users, user-plus, circle-x, wallet, ticket, star) are drafts too.

## Admin Dashboard (Chart style picker and Customize slice)

- `admin.dashboard.chartStyle.*`, `admin.dashboard.customize.*`: every string except the quoted ones ("Customize", "Choose modules", "Reset to default", "Cancel", "Save", "Chart style", "Soft", "Glow", "Your Dashboard was changed on another device", "Load latest", and the move announcement pattern "Sales trend moved to position 3 of 8"). Persian is an agent draft awaiting owner approval, including «شخصی‌سازی», «سبک نمودار», «نرم», «درخشان», the Move menu items, the three size names, «پر کردن», the reset and leave confirmations and the move announcement. The Glow palette (violet to blue) and the thumbnails are drafts too.
- `admin.dashboard.chartStyle.pro` («حرفه‌ای»), `admin.dashboard.customize.added` and `admin.dashboard.customize.choose.*` (the description, «نمونه», «همیشه نمایش داده می‌شود», the count line and «تمام»): the spec quotes only "Sample", "Always shown" and "N of M modules chosen" in English; the Persian and the rest are agent drafts awaiting owner approval. The Pro palette (green and red lines over slate bars), its thumbnail and the sample numbers in the Choose modules cards are drafts too.

- `admin.dashboard.customize.grip` («کشیدن {module} به جایی دیگر», "Drag {module} to a new place"): the grip's accessible name; an agent draft awaiting owner approval, Persian included.

## Reports page and the Sales report

- `admin.nav.items.reports` («گزارش‌ها»), `admin.permissions.keys.viewAnalytics.*` (the spec quotes "View reports" / «مشاهدهٔ گزارش‌ها»; the hint is a draft), `admin.reports.*`: the spec quotes only "Your role can't open any report.", "Up to 2 years, ending today at the latest.", "Couldn't load this report", "No data in this range yet", "Nothing in this range yet", "Open report", the "N provinces with no sales in this range" line, "each perfume's current brand" and the preset names. Every other English string and all Persian strings are agent drafts awaiting owner approval, including the toolbar labels, the table headings, the chart summary and the Persian preset names. The Reports icon and hue are drafts too.

## The other seven reports (Reports slice 2)

- `admin.reports.{now,percent,noRate,nothing,chartSummary,chartSummaryEmpty}`, `admin.reports.names.{products,customers,orders,payments,cancellations,wallet,discounts}` and `admin.reports.{products,customers,orders,payments,cancellations,wallet,discounts}.*`: the spec quotes only "Nothing in this range yet" and the report names in English. Every other English string and all Persian strings are agent drafts awaiting owner approval, including the report names «محصولات», «مشتریان», «سفارش‌ها و ارسال», «پرداخت‌ها», «لغو و بازپرداخت», «کیف پول», «تخفیف‌ها و پیشنهادها», the figure labels, the table headings and footnotes, and the "now" badge «اکنون».


## Analytics strips on the Orders and Users pages

- `admin.strips.*`: the spec quotes only "Insights", "Today", "Now", "Last 30 days", "Open report", "Updated HH:MM", "Refresh" and "Couldn't load" (the last four reuse `admin.reports.openReport` and `admin.dashboard.module.*`). Every other English string and all Persian strings are agent drafts awaiting owner approval, including «بینش‌ها», «امروز», «اکنون», «۳۰ روز گذشته», the four Orders figure labels (the spec names "Median hours paid → shipped"), the four Users figure labels, the show/hide Insights button names and the clickable figures' spoken name.

## Analytics strips on the other nine pages

- `admin.strips.{products,product,reviews,cancellationRequests,paymentReconciliation,wallets,discounts,discount,promotion}.*` and `admin.strips.windows.{last-90-days,all-time,since-created,since-started}`: the spec quotes figure names in English only (and «Total balance», «Total on hold» for Wallets). Every other English string and all Persian strings are agent drafts awaiting owner approval, including «ناموجود», «علاقه‌مندی‌ها», «دلیل پرتکرار», «لغو پس از پرداخت», the two manual-return labels and the four new window labels. The oldest-age line and the review count under a figure reuse `admin.dashboard.needsAttention.*` and `admin.dashboard.reviews.count`.

## Admin list card view

- `admin.listView.{label,table,cards}`: the owner approved the labelled "Table | Cards" switch (prototype variant B) but not its wording. The English strings and the Persian «نمایش», «جدول», «کارت‌ها» are agent drafts awaiting owner approval.

## Shop content: FAQ tab (2026-11-03, spec `admin-shop-content` "FAQ tab")

- `admin.shopContent.tabs.faq` and every key under `admin.shopContent.faq` (title, description, the question count, the empty state, column names, grip, Move menu and its announcement, actions, counter, the add/edit dialog, the delete confirmation and the toasts), and the four audit labels `admin.auditLog.actions.{faqCreate,faqUpdate,faqDelete,faqReorder}`. Every English string and all Persian strings are agent drafts awaiting owner approval.

## Admin push subscriptions API (#439)

- `PUSH_TEST_COPY.fa` in `shared/constants/admin-channels.ts` (the test push title and body) and the
  `admin.auditLog.actions.adminPushSubscriptionCreate` label.

## Live inbox alerts and the This device section (issue #436; spec `admin-notifications` "Live inbox", "Notification settings page")

- `admin.account.notifications.account.*` and `admin.account.notifications.device.*`, and `admin.notifications.live.summary`. The spec quotes only "Your account", "Applies to every browser you use", "This device", "Only this browser on this computer", "Play a sound on this device" and "{n} new notifications" (with View all, which reuses `admin.notifications.viewAll`; the toast's Open reuses `admin.notifications.open`). The Sound card title and help line, and all the Persian («حساب شما», «این دستگاه», «پخش صدا روی این دستگاه», «{n} اعلان جدید» and the rest), are agent drafts awaiting owner approval.

## Admin PWA shell (issue #437; spec `admin-shell` "Installable admin app", `admin-notifications` "Notification settings page")

- `admin.shell.installApp` and `admin.account.notifications.device.install.*`. The spec quotes "Install Peyda Admin", "Use the install icon in your browser's address bar" and "Installed app ✓" in English only; the card title and help line and all the Persian («نصب برنامه», «نصب مدیریت پیدا», «از نماد نصب در نوار آدرس مرورگر استفاده کنید», «برنامه نصب شده است ✓») are agent drafts awaiting owner approval. The Persian manifest names «مدیریت پیدا» / «پیدا» are quoted in the spec.

## Push in the browser (issue #440; spec `admin-notifications` "Notification settings page", "Push notification display and click")

- `admin.account.notifications.channels.push`, `admin.account.notifications.send.push`, every key under `admin.account.notifications.push.devices` and `admin.account.notifications.device.push` (including `toast.*`), and every key under `admin.shell.pushBanner`. The spec quotes the English strings for "Browser push", "Send my notifications as push", "Your devices", "(this browser)", "last notified {time}", "never", "Remove", "Push here", "This browser: On / Off", "Turn on push here", "Send test notification", "Turn off here", the blocked, iOS and unsupported lines, the degraded line and the banner text with "Turn on" and "Not now". The help lines, the toasts, and all the Persian («اعلان مرورگر», «دستگاه‌های شما», «(این مرورگر)», «آخرین اعلان {time}», «هرگز», «حذف», «روشن کردن اعلان در این دستگاه», «حالا نه» and the rest) are agent drafts awaiting owner approval.

## Site title (decision log "Site title", 2026-11-08)

- `nuxtSiteConfig.name`: the owner chose "Peyda-Perfumes" for English; the Persian «عطر پیدا» is an agent draft awaiting owner approval.

## Mobile landing search (storefront mobile polish, 2026-11-09)

- `landing.search.close`: the Cancel button that closes the full-screen search on phones. The Persian «انصراف» reuses the wording already used for other Cancel actions but is an agent draft awaiting owner approval.

## Enamad seal (footer, 2026-11-09)

- `footer.enamad`: the alt text of the Enamad trust-seal badge. «نماد اعتماد الکترونیکی» is Enamad's own name for the seal; the English line is an agent draft. Both await owner approval.

## Filter carousels (shop filters, 2026-11-09)

- `shop.catalog.filters.prev` and `shop.catalog.filters.next`: the accessible names of the Notes and Brands carousel arrows ("Previous {group}", "More {group}"). English and Persian are agent drafts awaiting owner approval.

## Blog schema, permission and audit labels (issue #483; specs `admin-blog`, `admin-accounts`, `admin-audit-log`)

- `admin.permissions.keys.manageBlog.label` and `.hint`: English and Persian ("Manage blog" / «مدیریت بلاگ») are agent drafts awaiting owner approval.
- `admin.auditLog.actions.blogCategory*`, `admin.auditLog.actions.blogArticle*`, and `admin.auditLog.details.open.article`: English labels come from `.specs/admin-audit-log/spec.md`; the Persian labels («دسته‌بندی بلاگ …», «مقاله بلاگ …», «باز کردن مقاله») and "Open article" are agent drafts awaiting owner approval.
