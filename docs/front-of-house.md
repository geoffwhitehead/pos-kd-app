# Front of house displays

Deploy the bookings API and POS server first. Update the display Worker, Backoffice and every till before service. Start with a fresh service when possible. Older tills cannot confirm open cheques or report collection, so mixed versions can trigger warnings.

## Behind the bar

1. Set the Chromebox to extended desktop. Open `/foh` on the kitchen display host and pair once with a POS device code from Backoffice.
2. Choose **Arrange across displays** in Chrome and allow window management and pop-ups. The launcher opens up to three windows, from left to right. With two monitors it opens service and orders. The individual links also work.
3. Double-click a board for full screen. The Nomi wordmark returns to the launcher.
4. In Backoffice, open **Devices** and find **Kitchen and front of house displays**. Name each window for its physical location. Open a different starting path for each monitor. Backoffice identifies each window by the paired device and starting path, even after changing its assigned view.

| Starting path | Default view |
| --- | --- |
| `/foh/service` | Arrivals, turns, open tables and recent calls |
| `/foh/orders` | Cheques, service timers, takeaway collections and an estimate for two starters and two mains |
| `/foh/performance` | Arrival forecast, team figures and reviews or service checks |
| `/` or `/kitchen` | Kitchen |

Use one browser profile to share the pairing and FOH board updates. Windows without Web Locks and BroadcastChannel poll independently. Each screen reports its version and latest successful board refresh roughly every 20 seconds. **Reload browser** reloads the running page. ChromeOS controls window restoration on reboot. Check monitor order, pairing and full screen after a cold start.

Hours use London time. The default live window runs from 10:00 to 23:00. Equal start and end times enable continuous operation. Overnight windows are supported. Idle windows check every minute outside hours and return to five-second polling for active service or bookings within an hour. Brightness settings dim the page. FOH text size adjusts the number of rows that fit on a page.

## During service

- Joined bookings count once. Late arrivals stay visible until seated, explicitly linked, removed from the diary or past their scheduled departure. A table turn highlights 15 minutes before departure or the next booking on an occupied table.
- The display links a cheque automatically only when there is one seated party at the table. Resolve **Check link** on the till under **Collections & tables** by choosing the correct party or **Walk-in**. Links follow the cheque ID.
- Kitchen notes are excluded from calls. The till publishes stored orders and table calls. Timers use item and call timestamps. A tick marks a completed interval. No readiness or serving time is assumed.
- Use **Collections & tables** on the till to confirm **Collected** at handover. Paid orders stay visible even when the till reuses the number. Check the name, time and final five ID characters. Unconfirmed paid orders drop off 12 hours after payment sync or the scheduled collection, whichever is later.
- **Check till** means an open cheque has gone three minutes without confirmation. Verify it on the till. After six hours without confirmation it drops off the board. The collection estimate is suppressed when demand is unreliable.
- Pages rotate every 12 seconds. A warning appears if active polling fails or there is no update for 30 seconds. Missing diary data suppresses arrival counts.

| Timer | Amber | Red | Stops or resets |
| --- | ---: | ---: | --- |
| Food | 10 min | 15 min | First drinks to first food |
| Call | 20 min | 30 min | First food to first subsequent table call, only with starters |
| Drinks | 30 min | 45 min | Restarts with the latest bar item |

Backoffice sets red thresholds for each screen. Amber starts at two thirds of the configured time. Confirm the menu uses Bar and Kitchen printer groups and recognisable starter, cocktail and dessert print categories.

## Team view

The chart shows expected arrivals over the next two hours. The team panel uses closed cheques from updated tills, with a 04:00 London service-day boundary. It compares last week through the same local minute when available. There is no historical backfill. Linked covers count each party once. Per-cover figures use only those parties' drinks and desserts. First order measures minutes from opening a dine-in cheque to its first item. Set a covers goal of zero to hide it.

Google reviews rotate every 20 seconds once the server has Google Business Profile access. Otherwise the panel shows service checks. The optional adaptive setting prioritises checks when a party is late, a turn is imminent or a collection is overdue.
