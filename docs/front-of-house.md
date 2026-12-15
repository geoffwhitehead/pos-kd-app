# Front of house displays

Deploy the bookings API first, then the POS server, display Worker and Backoffice. Update the tills after the server to enable periodic refreshes. Tills continue to publish and clear snapshots through the original endpoints.

## Behind the bar

1. Set the Chromebox to extended desktop. Open `/foh` on the kitchen display host and pair once with a POS device code from Backoffice.
2. Choose **Arrange across displays** in Chrome and allow window management and pop-ups. The launcher opens up to three windows, from left to right. With two monitors it opens service and orders. The individual links also work.
3. Double-click a board for full screen. Select the clock to return to the launcher.
4. In Backoffice, open **Devices** and find **Kitchen and front of house displays**. Name each window for its physical location. Open a different starting path for each monitor. Backoffice identifies each window by the paired device and starting path, even after changing its assigned view.

| Starting path | Default view |
| --- | --- |
| `/foh/service` | Booking diary, arrivals, turns and recent calls |
| `/foh/orders` | Fixed table heatmap, service timers, open takeaways and an estimate for two starters and two mains |
| `/foh/performance` | All open takeaways, live covers and recent Google reviews or service checks |
| `/` or `/kitchen` | Kitchen |

Use one browser profile to share the pairing and FOH board updates. Windows without Web Locks and BroadcastChannel poll independently. Each screen reports its version and latest successful board refresh roughly every 20 seconds. **Reload browser** reloads the running page. ChromeOS controls window restoration on reboot. Check monitor order, pairing and full screen after a cold start.

Hours use London time. The default live window runs from 10:00 to 23:00. Equal start and end times enable continuous operation. Overnight windows are supported. Idle windows check every minute outside hours and return to five-second polling for active service or bookings within an hour. Brightness settings dim the page. FOH text size adjusts the number of rows that fit on a page.

## During service

- The diary shows a rolling three-hour window. The strip under the time labels shows expected covers in each 15-minute interval. Green means one or two parties, amber three or four, and red five or more. Dashed blocks are unfilled planned slots. Joined parties count once. Late arrivals stay visible until seated, removed from the diary or past their scheduled departure.
- The table heatmap keeps empty tables in place. Enable **Arrange table service using the till floor plan** to follow the relative positions on the till. The fixed grid is used when the plan is incomplete or too dense.
- The board matches cheques to a single seated party on each refresh. **Check diary** indicates a seating conflict. A seated party without an observed cheque prompts a check from minute five until minute twenty. If this window previously saw a matching cheque for the same party, it shows **Bill cleared** instead. The window remembers this only while open. It cannot confirm payment.
- Kitchen notes are excluded from calls. Timers use item and call timestamps. No readiness or serving time is assumed.
- Takeaways show the promised time while the cheque is open. Payment clears the order, even for prepayments. There is no separate collection step. A late order stays visible while unpaid, subject to the six-hour stale snapshot filter measured from the latest order update, server refresh or collection time.
- Overflowing diary lists rotate every 12 seconds. Takeaway lists never rotate. A warning appears if polling fails or no update arrives for 30 seconds. Missing diary data suppresses arrival counts. **Check till sync** means an updated till has gone over three minutes without refreshing an open cheque. Older tills cannot report this. **Stale** means the screen itself has lost contact or has no recent board update.
- Arrival counts cover the next 15, 30 and 60 minutes. Late parties appear separately. The gold symbols indicate accessibility needs, a birthday, another celebration, a special request, six or more guests and a booking made on the day of service. The access symbol flags a recorded need. Check the booking for details and seating arrangements. Changes compare consecutive available diary updates. Only confirmed cancellations are labelled cancelled.
- Each heatmap cell shows the table number and minutes seated at top left, with the highest priority alert at top right. The middle row shows service stage and minutes since the last drinks order. The bottom row shows planned departure (**End**) and the next reservation (**Next**) or unfilled slot (**Plan**). A dash means no time is available. Guest names stay in the diary. A gap under ten minutes is a tight turn. It is flagged up to 30 minutes ahead.

| Timer | Amber | Red | Stops or resets |
| --- | ---: | ---: | --- |
| Food | 10 min | 15 min | First drinks to first food |
| Call | 20 min | 30 min | First food to first subsequent table call, only with starters |
| Drinks | 30 min | 45 min | Restarts with the latest bar item |

Backoffice sets red thresholds for each screen. Amber starts at two thirds of the configured time. Confirm the menu uses Bar and Kitchen printer groups and recognisable starter print categories.

## Service overview

Seated and expected covers come from the diary. The table service screen handles dine-in orders. Both screens keep all open takeaways visible in collection order. A past collection time does not confirm that an order was collected.

The overview shows collection time, customer name, cheque reference and item count. Tickets show the time the order came in and group dishes in kitchen print category order. Quantities align on the right. Modifiers and notes sit beneath each dish. Longer orders show category totals and direct staff to the till. With 17 or more open takeaways, all tickets switch to summaries.

Reviews expand as cheques clear. At ten open takeaways the cheques fill the screen. Reviews return automatically below ten.

**Google reviews (days)** in Backoffice sets a rolling window of 1 to 14 days, defaulting to 72 hours. The panel counts all reviews written in that window, including ratings without text. Dates use London time. The overall Google rating and count are separate. If the reviews overflow, numbered pages advance every 20 seconds. Urgent checks can appear alongside the reviews. A failed or disabled feed shows service checks with a status message. A successful feed with no recent reviews says so.

## Saturday rehearsal

Open `/foh/demo` or choose **Preview a busy Saturday** on the launcher. The three demo routes use the same rendering and order processing as live boards. Names, orders, reviews and estimates are examples. The demo uses separate windows and skips live board polling, screen management and secondary data requests.

The two-minute loop starts at 19:15 London time with 23 table positions across two floors. T7 orders food after 12 seconds and T3 calls after 24 seconds. Watch the diary for a cancellation on T21, a time change on T19 and a new booking on T22. The takeaway queue grows from six to nine at 24 seconds and to twelve at 48 seconds. Three cheques clear at 96 seconds. At 108 seconds the queue clears to show the expanded reviews panel.

On the Chromebox, check legibility from behind the bar. Then switch to the paired live boards and test closing one window, losing the network, sleep and wake. Confirm each remaining window returns to its assigned board and the last update advances. Verify a table call separately from a kitchen note.
