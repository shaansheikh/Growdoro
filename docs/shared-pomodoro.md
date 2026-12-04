# Use the shared Pomodoro in your existing Growdoro garden

This integration keeps Growdoro’s garden, accounts, Sessions, Packs, and inventory.
Its **Use shared Pomodoro** option connects the original Timer tab to the
Shaanbot timer API. The Mac menu bar app and Pi still use that same backend.

When shared mode is open, Growdoro imports newly finished focus sessions into the
paired account’s existing session history. Then open **Packs** and claim the reward
as usual. If the browser was closed during a session, switch back into shared mode
and it catches up. It does not create a new garden, migrate old data, or auto-claim
packs. Canceling the timer does not earn a pack. Repeated imports map to one session
and never reset a pack’s claimed status.

## Local trial before deploying

1. Start the Shaanbot prototype on your Mac using its default loopback
   address. SQLite works for this trial; Firebase configuration is optional.
2. Use an InstantDB app and Growdoro account you control (a staging app is best for
   the first test). Configure Growdoro’s existing InstantDB and Google sign-in
   settings. Get the intended account's InstantDB user UUID from that app’s
   dashboard. The route always checks Growdoro sign-in against this exact UUID.
3. Set the following in Growdoro’s untracked `.env.local`:

   | Variable | Purpose |
   | --- | --- |
   | `NEXT_PUBLIC_SHARED_POMODORO` | Set to `1` to show the option in the Timer tab. |
   | `SHAANBOT_POMODORO_ORIGIN` | For example, `http://127.0.0.1:8787` on the same host. For different hosts, use the backend’s private HTTPS origin. |
   | `SHAANBOT_POMODORO_API_TOKEN` | The backend’s owner token. Required for a non-loopback origin, or whenever the backend uses a token. Server-side only. |
   | `SHAANBOT_POMODORO_GROWDORO_USER_ID` | The paired InstantDB account UUID. Server-side only. |
   | `SHAANBOT_POMODORO_SYNC_FROM` | Earliest completion timestamp to import, in ISO 8601 with timezone. Use the current timestamp to avoid importing old prototype runs. |
   | `NEXT_PUBLIC_INSTANT_APP_ID`, `INSTANT_APP_ADMIN_TOKEN` | Growdoro’s existing InstantDB configuration. Keep the admin token server-side. |

4. Run `npm ci` and `npm run dev` from Growdoro. Sign in to the paired account,
   set up your Growdoro profile if needed, open **Timer**, and click **Use shared
   Pomodoro**. Start a short session from Growdoro or the Mac app. After finishing
   it, check **Sessions** and **Packs**. Refresh and re-enable shared mode to confirm
   the session isn't duplicated.

This is an opt-in single-account bridge. It does not change the Firebase rules,
InstantDB schema, Growdoro's existing reward logic, or your live deployment. It
expects the Growdoro deployment itself to have network access to the configured
Shaanbot endpoint. Configure access and test in staging before turning it on for a live app.
