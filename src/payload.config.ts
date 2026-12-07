import { postgresAdapter } from "@payloadcms/db-postgres";
import { resendAdapter } from "@payloadcms/email-resend";
import { lexicalEditor } from "@payloadcms/richtext-lexical";
import { vercelBlobStorage } from "@payloadcms/storage-vercel-blob";
import dns from "dns";
import path from "path";
import { attachDatabasePool } from "@vercel/functions";
import { buildConfig } from "payload";
import type { CollectionConfig, GlobalConfig } from "payload";
import { payloadTotp } from "payload-totp";
import type { Pool } from "pg";
import { fileURLToPath } from "url";
import sharp from "sharp";

// Prefer IPv4 when resolving. Supabase's shared pooler host answers on IPv4 and the direct
// connection endpoint is IPv6-only, so this keeps resolution pointed at the reachable one from
// Vercel, which has no IPv6 egress.
//
// Historical note, because the comment that used to sit here was wrong and cost a lot of time:
// this was originally added on the theory that DNS returning an IPv6 address first was what made
// connections hang for exactly connectionTimeoutMillis. It wasn't. That hang was a pool-queue
// timeout caused by a connection dying while Vercel had the instance frozen -- see the pool
// configuration below. This line is kept because preferring IPv4 is correct here regardless, not
// because it fixed anything.
dns.setDefaultResultOrder("ipv4first");

/**
 * Two-factor sign-in (payloadTotp, below) puts its code check in front of every access rule,
 * and its check refuses anyone not signed in. That would close everything the public reads
 * through Payload itself -- every photo on the site is served from /api/media/file/... -- so
 * these keep "read" exactly as written. Writes, and the admin-only reads (users, score changes,
 * the live-blog trigger log), still need the code.
 */
function keepReadPublic<T extends CollectionConfig | GlobalConfig>(entity: T): T {
  return { ...entity, custom: { ...entity.custom, totp: { disableAccessWrapper: { read: true } } } };
}

import { Users } from "./collections/Users";
import { Media } from "./collections/Media";
import { Players } from "./collections/Players";
import { Venues } from "./collections/Venues";
import { Articles } from "./collections/Articles";
import { ArticleCategories } from "./collections/ArticleCategories";
import { Championships } from "./collections/Championships";
import { TeeTimeRounds } from "./collections/TeeTimeRounds";
import { LegalPages } from "./collections/LegalPages";
import { Scorecards } from "./collections/Scorecards";
import { LiveBlogPosts } from "./collections/LiveBlogPosts";
import { LiveBlogTriggerLog } from "./collections/LiveBlogTriggerLog";
import { ScoreChanges } from "./collections/ScoreChanges";
import { HomepageSettings } from "./globals/HomepageSettings";
import { CookieBannerSettings } from "./globals/CookieBannerSettings";
import { LiveBlogConfig } from "./globals/LiveBlogConfig";
import { SiteTheme } from "./globals/SiteTheme";
import { SponsorClock } from "./globals/SponsorClock";
import { TournamentStatus } from "./globals/TournamentStatus";
import { NewsTicker } from "./globals/NewsTicker";
import { PageBanners } from "./globals/PageBanners";
import { Sponsors } from "./globals/Sponsors";
import { SocialLinks } from "./globals/SocialLinks";
import { ContactPageSettings } from "./globals/ContactPageSettings";
import { MediaPageSettings } from "./globals/MediaPageSettings";
import { CareersPageSettings } from "./globals/CareersPageSettings";
import { SEOSettings } from "./globals/SEOSettings";
import { MainMenu } from "./globals/MainMenu";

const filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(filename);

/**
 * Forces DATABASE_URL onto Supavisor's transaction-mode port (6543) instead of session mode (5432).
 *
 * Session mode hands every client its own backend connection for the whole session, so the ceiling
 * is the pool size -- 15 on this project. That is unworkable on Vercel: instances are frozen
 * between invocations rather than shut down, so each one keeps holding its connections instead of
 * releasing them, and they accumulate across instances until everything fails with
 * "(EMAXCONNSESSION) max clients reached in session mode". Neither pool size helps -- max: 1 lets a
 * single connection that died during a freeze starve an instance permanently, and max: 3 hits the
 * 15-client ceiling under real traffic. Both were observed in production on 2026-09-07/08.
 *
 * Transaction mode multiplexes many clients over few backend connections and allows 200 clients,
 * which is the pattern serverless needs. Confirmed reachable on the same shared pooler host, over
 * IPv4, at ~570ms -- no dedicated pooler and no paid IPv4 add-on required (see /api/db-ping).
 *
 * Done here rather than by editing DATABASE_URL so the credential itself never has to be re-entered
 * (a re-paste is what caused an outage on 2026-09-07). Only the port is rewritten; if the env var
 * is ever pointed at 6543 directly this becomes a no-op. Falls back to the raw value unchanged if
 * it can't be parsed, so a malformed URL fails loudly at connect time rather than silently here.
 */
/**
 * The configured connection string, under either name, with Vercel's placeholder rejected.
 *
 * `vercel env pull` writes `DATABASE_URL="[SENSITIVE]"` into .env.production.local for an env var
 * marked sensitive -- it will not export the real value. That literal is not a no-op: pg's
 * connection-string parser reads it as `{ host: "base", database: "[SENSITIVE]" }`, because the
 * brackets make it look like a bare database name. So `next build` locally spent months failing
 * every query with `getaddrinfo ENOTFOUND base` while still exiting 0, and prerendered zero venue
 * and player pages instead of the full set. A build that compiles but never reaches the database
 * looks exactly like a build that worked, which is the reason this is worth guarding rather than
 * leaving as noise.
 *
 * DATABASE_URI is accepted too: it is the name Payload's own docs use, the name this project's
 * .env.local actually sets, and nothing was reading it.
 */
function configuredConnectionString(): string {
  // Vercel writes this for any env var marked sensitive; it is a marker, not a value.
  const usable = (value: string | undefined): string => (!value || value === "[SENSITIVE]" ? "" : value);
  return usable(process.env.DATABASE_URL) || usable(process.env.DATABASE_URI) || "";
}

function transactionPoolerConnectionString(): string {
  const raw = configuredConnectionString();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    // Only rewrite Supavisor's own pooler host. A direct-connection or non-Supabase host has no
    // 6543 endpoint, and silently redirecting it would be worse than leaving it alone.
    if (!url.hostname.includes("pooler.supabase.com")) return raw;
    url.port = "6543";
    return url.toString();
  } catch {
    return raw;
  }
}

export default buildConfig({
  /**
   * Hands the pg pool to Vercel so it closes idle connections before an instance is suspended.
   *
   * 2026-11-09 outage: the home page lost its hero, weather and live blog -- each section's query
   * failed with "(EMAXCONN) max client connections reached, limit: 200" from Supavisor and fell
   * back to empty. idleTimeoutMillis (below) can't prevent this on its own: its timer only runs
   * while the instance is awake, so a frozen instance keeps up to `max` connections open at the
   * pooler indefinitely, and about 34 of them fill all 200 slots. Nine deploys in one afternoon each
   * left their instances frozen and still holding connections. attachDatabasePool releases them at
   * the point Vercel suspends the instance, which is the gap the idle timeout can't reach.
   * Only on Vercel: locally there is no suspension to hook.
   */
  onInit: async (payload) => {
    const pool = (payload.db as unknown as { pool?: Pool }).pool;
    if (pool && process.env.VERCEL) attachDatabasePool(pool);
  },
  /**
   * The sites allowed to use the admin sign-in cookie. With this list empty, Payload accepted the
   * cookie from any website, so a link elsewhere to one of the admin tools that change data from a
   * plain address (resetting a championship, say) would have run as whoever was signed in. Now a
   * request from another site is refused: Payload checks the Origin header against this list, or,
   * where a browser sends none, asks it to be same-site. Branch previews add their own address.
   */
  csrf: [
    "https://thelegsopen.com",
    "https://www.thelegsopen.com",
    "http://localhost:3000",
    "http://192.168.0.37:3000",
    ...[process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL].filter((host): host is string => Boolean(host)).map((host) => `https://${host}`),
  ],
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
    meta: {
      titleSuffix: " — The Legs Open Admin",
      icons: [{ url: "/icon.svg", type: "image/svg+xml" }],
    },
    components: {
      graphics: {
        Logo: "/components/admin/BrandLogo#BrandLogo",
        Icon: "/components/admin/BrandIcon#BrandIcon",
      },
    },
  },
  /**
   * ADDING A COLLECTION ALSO CHANGES payload_locked_documents_rels.
   *
   * Payload holds a lock on a document while someone has it open in the admin. The lock row
   * lives in payload_locked_documents and points at the document through
   * payload_locked_documents_rels, whose `document` field is a polymorphic relationship to
   * every collection here that doesn't set lockDocuments: false (payload/dist/locked-documents/
   * config.js). That means the rels table carries one <collection>_id column per collection, and
   * a new collection needs its column added there by hand -- this project has no migrations, and
   * Payload only pushes schema in development, which can't be run against the production
   * DATABASE_URI.
   *
   * Miss it and the symptom points nowhere near the cause: list views still work, because they
   * take no lock, while EVERY collection's individual record page fails -- players, championships,
   * the lot -- since they all run the same lock query. The browser console stays clean and the
   * page just renders empty; the real error is only in the Vercel runtime log, as
   * `column payload_locked_documents_rels.<new_collection>_id does not exist`. That happened on
   * 2026-11-07 when article-categories went in, and cost an afternoon of looking at the wrong
   * collections.
   *
   * So a new collection is three things, not one:
   *   1. its own table (plus _<slug>_v if drafts are enabled -- see Articles)
   *   2. any column on the collections that reference it
   *   3. <slug>_id on payload_locked_documents_rels, with its FK and index
   */
  collections: [
    Users,
    ...[Media, Players, Venues, Articles, ArticleCategories, Championships, TeeTimeRounds, LegalPages, Scorecards, LiveBlogPosts].map(keepReadPublic),
    LiveBlogTriggerLog,
    // lockDocuments: false, so unlike the others it has no column on payload_locked_documents_rels.
    ScoreChanges,
  ],
  globals: [
    ...[
      HomepageSettings,
      CookieBannerSettings,
      LiveBlogConfig,
      SiteTheme,
      SponsorClock,
      TournamentStatus,
      NewsTicker,
      PageBanners,
      Sponsors,
      SocialLinks,
      ContactPageSettings,
      MediaPageSettings,
      CareersPageSettings,
      SEOSettings,
      MainMenu,
    ].map(keepReadPublic),
  ],
  editor: lexicalEditor(),
  // Without this, Payload has nowhere to actually deliver account emails (forgot-password
  // chief among them) -- it just logs the subject line and drops the message. defaultFromAddress
  // must be on a domain verified with Resend (Settings > Domains in the Resend dashboard), or
  // Resend will reject the send.
  email: resendAdapter({
    apiKey: process.env.RESEND_API_KEY || "",
    defaultFromAddress: "admin@thelegsopen.com",
    defaultFromName: "The Legs Open",
  }),
  secret: process.env.PAYLOAD_SECRET || "",
  typescript: {
    outputFile: path.resolve(dirname, "payload-types.ts"),
  },
  db: postgresAdapter({
    // Never let a dev server reshape the database: this project has no migrations, schema changes
    // are SQL run by hand in Supabase, and Payload's development push would otherwise try to make
    // the live tables match this config on boot. (.env.local is a read-only login since
    // 2026-11-17, which would refuse it anyway, but refusing at the database could stop the boot.)
    push: false,
    pool: {
      connectionString: transactionPoolerConnectionString(),
      // Required now that "Enforce SSL on incoming connections" is on in Supabase (2026-09-07,
      // following their support's diagnosis of "could not accept SSL connection: EOF detected" in
      // their Postgres logs) -- without this, pg never attempts SSL at all, and the pooler now
      // rejects every connection outright with (ESSLREQUIRED). rejectUnauthorized: false because
      // Supabase's pooler certificate isn't in Node's default trust store; this still encrypts the
      // connection, it just doesn't verify the certificate chain against a CA bundle.
      ssl: { rejectUnauthorized: false },
      // DATABASE_URL now points at Supabase's Session pooler (aws-1-eu-west-2.pooler.supabase.com),
      // which Supabase's own docs describe as "IPv4 proxied for free" -- unlike the direct-connection
      // host, which is IPv6-only unless you pay for their IPv4 add-on. That direct-connection host
      // is what the earlier `family: 4` socket override (forcing pg's TCP connect to IPv4) was built
      // for, after builds failed with "connect ENETUNREACH 2a05:..." against it. But that override
      // kept producing a plain 20s "timeout exceeded when trying to connect" hang even after
      // switching DATABASE_URL to this pooler host -- which shouldn't need forcing at all, since it
      // has no IPv6 address to race against. That pointed at the override itself silently breaking
      // every connection attempt (rather than any real unreachable address), so it's removed here;
      // the pooler host's own IPv4-only DNS answer makes Node's default connect behavior sufficient.
      // WHAT WAS ACTUALLY WRONG (2026-09-08). For a day and a half this pool produced
      // "timeout exceeded when trying to connect" on most requests, and every theory that blamed
      // Supabase (IPv6, credentials, compute size, SSL, pooler health) turned out to be wrong.
      // A diagnostic route (/api/db-ping, temporary) measured four things from inside the same
      // Vercel function, at the same moment, on this same DATABASE_URL:
      //
      //   bare pg Client         ok,   588 ms
      //   raw pg Pool, max 1     ok,   629 ms   (two concurrent queries)
      //   raw pg Pool, max 5     ok,   555 ms
      //   THIS pool (Payload)    FAILED, 20,523 ms
      //
      // ...while this pool's own counters read `total: 1, idle: 0`. So the network and the pooler
      // were never the problem: this pool was holding its single connection and never getting it
      // back. Every later query queued behind it and gave up after connectionTimeoutMillis.
      //
      // The trap is that node-postgres uses the wording "timeout exceeded when trying to connect"
      // for BOTH a failed handshake and a pool-queue timeout. It reads like a network fault and
      // isn't one. The tell is the timing: a queue timeout lands on connectionTimeoutMillis to the
      // millisecond (20,001 ms), where a real handshake failure varies.
      //
      // Cause: Vercel freezes an instance between invocations. A connection still open at freeze
      // time is dead when the instance thaws, but the pool still counts it. Three settings below
      // are what keep that from being fatal.
      //
      // idleTimeoutMillis, back down to 10s from the 60s tried on 2026-09-07. That 60s change was
      // meant to keep a connection warm between admin clicks; what it actually did was hold
      // connections open long enough to be caught by a freeze, which is what turned an occasional
      // failure into a constant one.
      idleTimeoutMillis: 10_000,
      // Drop idle clients rather than keeping them (and the pool) alive between invocations --
      // the recommended posture for serverless, and the counterpart to the short idle timeout.
      allowExitOnIdle: true,
      // Development waits up to 5 minutes. A dev server on someone's own computer is a round trip
      // from the database, and a cold player page rebuilds 14 years of leaderboards (about 1,500
      // queries): at 20s those queued past the limit, the failed reads were rightly not cached, and
      // so the next load started cold again and never warmed up. Production keeps 20s.
      connectionTimeoutMillis: process.env.NODE_ENV === "development" ? 300_000 : 20_000,
      // Not 1: at max: 1 a single connection that died during a freeze starves the instance
      // permanently. Not 3 either -- that was chosen while this pointed at the session pooler,
      // whose 15-client ceiling it then exhausted under real traffic. Now that connections go
      // through transaction mode (see transactionPoolerConnectionString above) the ceiling is 200
      // clients, so there is room for a page to actually run its queries in parallel rather than
      // three at a time. Still well short of 200 even with many instances warm at once.
      max: 6,
    },
  }),
  sharp,
  plugins: [
    vercelBlobStorage({
      collections: {
        media: true,
      },
      token: process.env.BLOB_READ_WRITE_TOKEN,
      // The admin sends the file straight from the browser to Blob storage rather than through a
      // Vercel function, whose request body is capped at 4.5MB -- which stopped any video (and the
      // occasional large photo) being uploaded at all.
      clientUploads: true,
    }),
    // Two-factor sign-in for the admin: a code from an authenticator app after the password.
    // forceSetup makes every admin account set it up at its next sign-in. Has to stay the last
    // plugin, because it wraps the access of everything registered before it. Lost the phone?
    // Clearing the account's totp_secret in Supabase (users table) turns it off for that account.
    payloadTotp({
      collection: "users",
      forceSetup: true,
      totp: { issuer: "The Legs Open" },
    }),
  ],
});
