# Deploying

Msgr runs as one container, built by the root `Dockerfile`: the API serves the built app from its own address, so one session cookie covers both, and brings the database up to date as it starts. Any host that runs a container next to a Postgres works the same way. [ADR 5](adr/0005-free-single-instance-hosting.md) explains why it's a single instance, and [manual-testing.md](manual-testing.md#9-optional-the-production-container) runs the image locally.

Ours runs on [Render](https://render.com)'s free web service, described by `render.yaml`, with the data in [Neon](https://neon.com)'s free Postgres (Render's own free database is deleted after 30 days). Both are in Frankfurt: keep the app and its database in the same region, since every query crosses between them. A Render service can't change region after it's created.

## Set it up

1. **Database.** Create a Neon project in AWS Europe Central 1 (Frankfurt) and copy its _direct_ connection string (connection pooling off); it starts with `postgresql://`. Append `&connect_timeout=15`: the database sleeps after 5 minutes without queries, and waking it takes a moment.
2. **App.** In Render, choose **New → Blueprint** and pick this repository. Paste the Neon string as `DATABASE_URL`. Render generates `JWT_SECRET`, and the app learns its own address from Render's `RENDER_EXTERNAL_URL`. Render deploys `main` once its CI checks pass. On every start the server checks for pending migrations with one query and runs them only then; until it's done, the app answers while GraphQL and `/healthz` wait, so a deploy whose migration fails never takes over.
3. **Email.** People sign in with a code sent to their email ([ADR 21](adr/0021-people-sign-in-with-a-code-by-email.md)), so Msgr doesn't start without a way to send it. Make an account at [Resend](https://resend.com) (free: 100 mails a day, no card), add a domain you own under **Domains** and let it set the DNS records (at Cloudflare, **Sign in to Cloudflare** does it), then make a key under **API Keys** with **Sending access** only. Set it in Render as `RESEND_API_KEY`, and `MAIL_FROM` to an address at that domain, such as `msgr@example.com`; no mailbox has to exist there. Who a mail went to and whether it arrived is under **Emails** in Resend.
4. **Notifications.** Generate keys once with `npx web-push generate-vapid-keys` and set them in Render as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Until then Msgr runs with notifications off and says so in its log. Keep the keys: new ones mean everyone turns notifications on again.
5. **Admin page.** Set `ADMIN_EMAILS` to your own account's email (comma-separate several) and `STORAGE_LIMIT_MB` to your Neon plan's storage, e.g. `1024`. You then get **Special → Storage…**, at `/admin`: how much of the database is used and left, and what fills it (text, pictures, movies, sounds, avatars, and each table). Everyone else finds nothing at that address. Admins also get **Special → Send a Sign-In Link…** and **Change an Email…** (below), which let them into anyone's account, so list only people you'd trust with that, and only addresses whose account is theirs. The sizes are Postgres's own; Neon's console may count a little differently.
6. **GIFs.** Create an app at [developers.giphy.com](https://developers.giphy.com/dashboard/) (an API app, not the SDK) and set its key in Render as `GIPHY_API_KEY`. Until then Attach has no GIF… and the log says GIFs are off. A new key allows 100 searches an hour for everyone together, plenty for a few friends; GIPHY's dashboard can ask for more. The server asks GIPHY and fetches its GIFs for everyone, so GIPHY never sees who searched ([ADR 17](adr/0017-gifs-come-through-the-server.md)).
7. **Video calls** need nothing. To find a way straight between two people, their browsers each ask a public STUN server for their own address: Cloudflare's, unless you name another as `STUN_URL` (`stun:stun.example.com:3478`). Set it to nothing and they ask nobody; calls between different networks then go through your server, about 5 KB a second for two people ([ADR 20](adr/0020-a-call-carries-its-own-codec.md)). A deploy ends the calls that are on.
8. **Metrics, traces and logs.** To see on your phone how Msgr is doing, and get an email when something's wrong, set `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_EXPORTER_OTLP_HEADERS`: [observability.md](observability.md) has the steps, on Grafana Cloud's free plan. Until then nothing is sent.
9. **First invite.** From your machine, against the production database:

   ```bash
   DATABASE_URL='<neon connection string>' CORS_ORIGIN='https://<your-app>.onrender.com' npm run invite
   ```

   Open the link, join, and invite everyone else from **File → Invite a Friend…**.

## When someone can't get at their email

Signed in as an admin (`ADMIN_EMAILS`, step 5), pick **Special → Send a Sign-In Link…**, find them and send them the link. It signs them in once, within a day, and signs them out everywhere else.

If it's you who's locked out, or mail isn't being sent at all, make the link from your machine, against the production database:

```bash
DATABASE_URL='<neon connection string>' CORS_ORIGIN='https://<your-app>.onrender.com' npm run sign-in-link -- you@example.com
```

## When an account has the wrong email

Accounts made before people signed in with codes may have an email nobody checked. Ask for the right one, then pick **Special → Change an Email…**, find the person and type it. Their codes go there from then on, and they stay signed in where they are. Do it soon: if the wrong address is really someone's, that person can get a code for the account. If you think someone has, send your friend a sign-in link as well, which signs everyone else out.

To change an admin's email, add the new one to `ADMIN_EMAILS` first (Msgr refuses until you have), and take the old one off afterwards.

## The free plans

- The app sleeps after 15 minutes without visitors, and the next visit takes about a minute to wake it. An uptime monitor that calls `/healthz` every 10 minutes keeps it awake (that's all of Render's 750 free hours, on this one service). Once the server is up, `/healthz` answers from memory, so Neon still sleeps and wakes in a second. Either way the app opens at once from its own shell on the device and waits for the server, and open tabs reconnect by themselves.
- Neither plan needs a card. Without one, going over a limit suspends the service until the next month instead of billing: Render gives 750 instance hours a month (one service running all month) and a few GB of outbound traffic; Neon gives 100 compute hours and 1 GB of storage.
- Resend sends 100 mails a day and 3,000 a month for nothing. Past that, nobody new gets a code until the next day; whoever is signed in stays so.
- The limits change; check [Render's](https://render.com/docs/free), [Neon's](https://neon.com/pricing) and [Resend's](https://resend.com/pricing) pages.
