# Deploy your own web workspace

[Home](../../README.md#self-hosting) · [Türkçe](../tr/deploy.md) · [Keys](models.md) · [Developer guide](development.md)

This installs a **new, empty Banana Studio** at your own web address. People can use it from Windows, Mac, phones or tablets. It does not connect to the maintainer's gallery or copy anyone's accounts, media or provider keys.

You can follow the main path entirely in a browser. “Deploy” means publishing the application on a hosting service. “Fork” means making a copy of this repository in your own GitHub account. The SQL below creates your application's database structure; you do not need to write it yourself.

## Before you start

| Account / service | Why it is needed |
| --- | --- |
| [GitHub](https://github.com) | Your copy of the source code |
| [Supabase](https://supabase.com/dashboard) | Database, Google sign-in and private media storage |
| [Vercel](https://vercel.com) | Website, backend functions and queue |
| [Google Cloud](https://console.cloud.google.com) | OAuth credentials for signing in with Google |
| Your chosen AI providers | Generation and text assistance; [key table](models.md) |

**Free-plan hosting:** Vercel Hobby rejects Cron schedules that run more than once per day. This repository keeps its queue trigger on Vercel and uses [Supabase Cron](https://supabase.com/docs/guides/cron) for the one-minute image-job recovery and Meta publishing sweeps. The Supabase project must have Cron, `pg_net` and Vault available. AI API usage, hosting and storage may have their own charges. For personal Mac use without hosting, choose the [standalone app](desktop.md).

## 1. Copy the repository

Open [banana-studio](https://github.com/orkunisitmak/banana-studio), click **Fork**, select your GitHub account and create the fork. Keep the source files, `api/`, `supabase/` and `vercel.json` together.

**Checkpoint:** the browser now shows **your account / banana-studio**. You will import this copy into Vercel. In this workspace, the web clone is on the `web-first` branch; unless you moved it to your own `main` branch, set the Vercel project's **Production Branch** to `web-first`. Deploying the wrong branch publishes the desktop source instead.

## 2. Create a fresh Supabase project

In the [Supabase dashboard](https://supabase.com/dashboard), create a new project. Choose your organization and region, set a strong database password, save it privately and wait for the project to be ready.

Use an empty project reserved for this application. The baseline creates tables and policies with fixed names; it is not an upgrade script for an unrelated database.

## 3. Create the tables and private media bucket

1. Open [the baseline SQL file](../../supabase/migrations/20261019123903_banana_studio_baseline.sql). On GitHub, use **Raw** or the copy button to copy the **entire file**.
2. In your new Supabase project, open **SQL Editor → New query**.
3. Paste the SQL and select **Run**. Run the baseline once on the new project.
4. In **Table Editor**, check for tables such as `profiles`, `generations`, `folders` and `authorized_emails`.
5. In **Storage**, check that the `media` bucket exists and is **private**. Keep its policies and the table access rules from the migration.
6. Run [`20261020170000_openrouter_video_tasks.sql`](../../supabase/migrations/20261020170000_openrouter_video_tasks.sql). It adds persistent task records for video providers that complete asynchronously.
7. Run [`20261028120000_image_job_unbilled_retries.sql`](../../supabase/migrations/20261028120000_image_job_unbilled_retries.sql). It recovers image jobs that fail before provider dispatch without charging another provider attempt.
8. After those migrations, run the full [`20261127190000_user_provider_keys.sql`](../../supabase/migrations/20261127190000_user_provider_keys.sql) file as a separate SQL Editor query. It creates the per-user key vault.
9. To connect Instagram, also run [`20261127193000_meta_instagram_accounts.sql`](../../supabase/migrations/20261127193000_meta_instagram_accounts.sql) as a separate query. It stores Meta tokens encrypted in a private table.
10. To schedule publishing, also run [`20261127200000_meta_publish_jobs.sql`](../../supabase/migrations/20261127200000_meta_publish_jobs.sql). It stores publishing jobs and their state.
11. To sync web provider choices across devices, run [`20261127203000_user_provider_preferences.sql`](../../supabase/migrations/20261127203000_user_provider_preferences.sql). It stores model/provider names only; API keys remain in the separate encrypted vault.
12. To queue Instagram posts automatically when generation completes, run [`20261127210000_meta_publish_automation.sql`](../../supabase/migrations/20261127210000_meta_publish_automation.sql). Automation starts disabled.
13. To handle Meta data deletion requests by removing the Instagram connection and its scheduled posts, run [`20261127211000_meta_data_deletion.sql`](../../supabase/migrations/20261127211000_meta_data_deletion.sql).
14. To configure automatic publishing separately for multiple Instagram accounts, run [`20261127212000_meta_publish_automation_multi_account.sql`](../../supabase/migrations/20261127212000_meta_publish_automation_multi_account.sql) after the earlier migrations. It upgrades the rule table and generation queue to support one automatic publishing rule per connected account.
15. To schedule the same post, Reel or Story to multiple accounts in one action, run [`20261127213000_meta_publish_multiple_accounts.sql`](../../supabase/migrations/20261127213000_meta_publish_multiple_accounts.sql). It creates all selected account jobs atomically.
16. To page through the full scheduled publishing queue, run [`20261127214000_meta_publish_queue_pagination.sql`](../../supabase/migrations/20261127214000_meta_publish_queue_pagination.sql). The queue starts with the soonest scheduled jobs and loads later jobs in batches.
17. To distribute worker capacity fairly across connected Instagram accounts, run [`20261127215000_meta_publish_fair_account_claim.sql`](../../supabase/migrations/20261127215000_meta_publish_fair_account_claim.sql). A sweep claims at most one ready job per account and skips accounts with an active publishing lease.
18. Run [`20261128110000_hermes_provider_access.sql`](../../supabase/migrations/20261128110000_hermes_provider_access.sql) to configure Hermes provider access and administrator controls.
19. Run [`20261128130000_meta_reel_video_size_limit.sql`](../../supabase/migrations/20261128130000_meta_reel_video_size_limit.sql) to enforce Instagram's 300 MB Reel video limit for both manual and automatic schedules.
20. Run [`20261128140000_meta_skip_workspace_imports.sql`](../../supabase/migrations/20261128140000_meta_skip_workspace_imports.sql) so importing a desktop archive does not enqueue historical media for automatic publishing.
21. Run [`20261128150000_hermes_provider_settings.sql`](../../supabase/migrations/20261128150000_hermes_provider_settings.sql) to store Hermes connection settings.
22. Run [`20261128150000_meta_instagram_token_refresh_sweep.sql`](../../supabase/migrations/20261128150000_meta_instagram_token_refresh_sweep.sql) so the publishing Cron refreshes connected Instagram tokens before they expire, including when no post is currently due.
23. Run [`20261128170000_meta_token_refresh_role_claim_compat.sql`](../../supabase/migrations/20261128170000_meta_token_refresh_role_claim_compat.sql) to grant the Meta token refresh job its required role claims.
24. Run [`20261128173000_service_role_claim_compat.sql`](../../supabase/migrations/20261128173000_service_role_claim_compat.sql) to support server service-role verification.
25. Run [`20261128180000_hermes_secret_role_claim_compat.sql`](../../supabase/migrations/20261128180000_hermes_secret_role_claim_compat.sql) to grant the service role access to the encrypted Hermes settings vault.
26. Run [`20261128190000_hermes_text_model.sql`](../../supabase/migrations/20261128190000_hermes_text_model.sql) to use Hermes as a text model provider.
27. Run [`20261128230000_campaign_drafts.sql`](../../supabase/migrations/20261128230000_campaign_drafts.sql) to save, reopen and approve content campaign drafts.
28. Run [`20261130110000_meta_instagram_post_drafts.sql`](../../supabase/migrations/20261130110000_meta_instagram_post_drafts.sql) to save Instagram post drafts to the user's private account and reopen them across devices.
29. Run [`20261130160000_harden_meta_instagram_post_drafts_rpc.sql`](../../supabase/migrations/20261130160000_harden_meta_instagram_post_drafts_rpc.sql) to make Instagram draft RPC access compatible with service-role API key formats.
30. Run [`20261130170000_meta_publish_recent_history.sql`](../../supabase/migrations/20261130170000_meta_publish_recent_history.sql) so the publishing manager pages newest jobs first and can load older history safely.
31. Run [`20261201120000_meta_instagram_audio.sql`](../../supabase/migrations/20261201120000_meta_instagram_audio.sql) to store an optional, Facebook Login-only Instagram music track and volume settings on scheduled Reels.
32. Run [`20261201130000_meta_reel_transcode_retry.sql`](../../supabase/migrations/20261201130000_meta_reel_transcode_retry.sql) to allow one fresh media-container retry after Instagram's first Reel processing failure.
33. Run [`20261201130000_service_role_claims_compat.sql`](../../supabase/migrations/20261201130000_service_role_claims_compat.sql) so server RPCs accept the service-role claim supplied with Supabase `sb_secret` keys. This also covers music-enabled Reel queue creation and the publishing worker.
34. Run [`20261202100000_meta_publish_history_archive.sql`](../../supabase/migrations/20261202100000_meta_publish_history_archive.sql) to keep publication history independent of gallery media and account connections. New queued posts receive a private media copy.
35. Run [`20261202110000_meta_publish_service_role_claim_compat.sql`](../../supabase/migrations/20261202110000_meta_publish_service_role_claim_compat.sql) so archive RPCs accept the current Supabase service-role claim format.
36. Run [`20261203120000_meta_insights_credentials.sql`](../../supabase/migrations/20261203120000_meta_insights_credentials.sql) to store a separate encrypted Instagram Login token for Insights without replacing the existing publishing connection.
37. Run [`20261203130000_meta_insights_service_role_claim_compat.sql`](../../supabase/migrations/20261203130000_meta_insights_service_role_claim_compat.sql) so Insights credential RPCs accept Supabase service-role claim formats.
38. Run [`20261203140000_meta_reel_audio_mute.sql`](../../supabase/migrations/20261203140000_meta_reel_audio_mute.sql) to allow `0` original-video volume when adding music to silent source Reels and align database validation with the API.
39. Run [`20261203150000_meta_reel_audio_service_role_claim_compat.sql`](../../supabase/migrations/20261203150000_meta_reel_audio_service_role_claim_compat.sql) so Reel-audio archive RPCs accept current service-role claims.
40. Run [`20261203160000_meta_publish_job_archive_source.sql`](../../supabase/migrations/20261203160000_meta_publish_job_archive_source.sql) to retain the source and Reel details in the publishing queue archive.
41. Run [`20261203170000_meta_publish_history_archive_claim_compat.sql`](../../supabase/migrations/20261203170000_meta_publish_history_archive_claim_compat.sql) so publication-history archive RPCs accept current service-role claims.
42. Run [`20261203180000_meta_facebook_pages.sql`](../../supabase/migrations/20261203180000_meta_facebook_pages.sql) to store admin-connected Facebook Page credentials separately from Instagram accounts.
43. Run [`20261204100000_meta_facebook_page_publish_jobs.sql`](../../supabase/migrations/20261204100000_meta_facebook_page_publish_jobs.sql) to create the Facebook Page text/image publishing queue, scheduling and history records.
44. Run [`20261204120000_publication_history_snapshots.sql`](../../supabase/migrations/20261204120000_publication_history_snapshots.sql) to retain media and post details in publication-history snapshots.
45. Run [`20261204153000_meta_facebook_page_post_drafts.sql`](../../supabase/migrations/20261204153000_meta_facebook_page_post_drafts.sql) to save and reopen Facebook Page post drafts for editing.
46. Run [`20261205090000_campaign_reviews.sql`](../../supabase/migrations/20261205090000_campaign_reviews.sql) to securely store campaign review links and feedback.
47. Run [`20261209120000_fix_provider_preference_save.sql`](../../supabase/migrations/20261209120000_fix_provider_preference_save.sql) to validate and save user model-provider preferences through the service-role RPC.

**Alternative: apply migrations with the Supabase CLI.** From the repository root, sign in, link the new empty project, and preview the migration list first:

```powershell
supabase login
supabase link
supabase db push --dry-run --remote
supabase db push --remote
```

Select the new Supabase project during `supabase link`. Confirm the dry-run list matches this repository's migrations before running the actual push. Then check the tables in **Table Editor** and confirm `media` is private in **Storage**. If you used the SQL Editor steps above, do not also run the CLI push; mixing both methods without reconciling migration history can cause schema errors. See the [Supabase migration deployment guide](https://supabase.com/docs/guides/deployment/database-migrations).

**Checkpoint:** the migrations applied successfully, the tables exist, and `media` is private.

## 4. Import your fork into Vercel

In Vercel, choose **Add New → Project**, connect GitHub if needed, and import **your fork**. Set **Production Branch** to the branch containing the web clone (`web-first`, or `main` if you moved the web code there). Use these settings:

| Setting | Value |
| --- | --- |
| Root directory | Repository root |
| Framework | Vite |
| Install command | `npm ci --ignore-scripts` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node.js | 24.x |

Keep the repository's Functions and Queue trigger. A static-only host or uploading `dist/` alone does not provide this application's backend. Configure the free-plan scheduler in the next step.

## 5. Add server environment variables

An environment variable is a named setting supplied to the application by Vercel. Add the following in the project setup or **Project Settings → Environment Variables**, targeting your Production deployment. Use your own service dashboards to copy values; do not put them into a source file on GitHub.

| Variable | What to enter | Required? |
| --- | --- | --- |
| `SUPABASE_URL` | Your project's URL from its Connect dialog | Yes |
| `SUPABASE_PUBLISHABLE_KEY` | Your project's publishable key; a legacy `anon` key is also accepted | Yes |
| `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase backend credential: a server secret key or legacy `service_role` key; this is the app's existing variable name | Yes, for server-owned jobs and tasks |
| `BANANA_USER_KEYS_ENCRYPTION_KEY` | Base64 value of 32 random bytes | Required to encrypt saved provider keys and Meta tokens |
| `META_INSTAGRAM_LOGIN_APP_ID` | Instagram App ID under Meta > Instagram > API setup with Instagram login > Business login settings | For new, direct Instagram connections |
| `META_INSTAGRAM_LOGIN_APP_SECRET` | Instagram App Secret from the same screen | For new connections and token refresh; server-only Secret |
| `META_INSTAGRAM_LOGIN_REDIRECT_URI` | `https://<your-domain>/api/meta/callback` | Must exactly match the Instagram Business Login OAuth redirect URI; falls back to the existing redirect variable when empty |
| `META_INSTAGRAM_APP_ID` / `META_INSTAGRAM_APP_SECRET` | Credentials for the previous Facebook Login flow | Keep for existing connections and compatibility until direct Instagram Login is configured |
| `META_INSTAGRAM_REDIRECT_URI` | `https://<your-domain>/api/meta/callback` | Existing Facebook Login callback; also usable as the fallback callback for the new flow |
| `META_GRAPH_API_VERSION` | `v27.0` | Optional Graph API version |
| `APP_URL` | App root, e.g. `https://<your-domain>` | OAuth return redirect |
| `CRON_SECRET` | A fresh random secret, preferably at least 32 characters, generated with your password manager | Yes |
| `OPENAI_API_KEY` | OpenAI key | For GPT Image 2.5 and/or GPT-6.1 Sol |
| `OPENROUTER_API_KEY` | OpenRouter key | For Opus 5.5, the initial creative default |
| `ANTHROPIC_API_KEY` | Anthropic key | Runs Opus 5.5 directly; used before OpenRouter when both are set |
| `GEMINI_API_KEY` | Google Gemini key | For Gemini text tasks and footage analysis |
| `FAL_KEY` | fal.ai key | For Nano Banana, H3 Max and supported video preprocessing |
| `EVOLINK_API_KEY` | EvoLink key | For Seedance |
| `YOUTUBE_API_KEY` | Key from a Google Cloud project with YouTube Data API v3 enabled | For YouTube lookup |

The Supabase Connect dialog and **Settings → API Keys** provide the project credentials. Keep the backend secret/service-role credential server-only. The app deliberately returns only the project origin and publishable key to its frontend. See [Supabase key types](https://supabase.com/docs/guides/getting-started/api-keys).

Generate `BANANA_USER_KEYS_ENCRYPTION_KEY` in a terminal with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"` and store it in Vercel as a **Secret**. Keep a secure backup; losing it makes saved user keys unreadable. Store provider keys and `CRON_SECRET` as **Secret** environment variables too. Never rename them with a `VITE_` prefix: that prefix exposes values to frontend builds. Workspace provider keys are optional when users add their own. Optional admin billing variables in [.env.example](../../.env.example) are not required to start. See [Vercel environment variables](https://vercel.com/docs/environment-variables).

## 5a. Configure the free-plan scheduler

Supabase Cron calls the two protected Vercel endpoints every minute. In the Supabase Dashboard, open **Integrations → Cron** and ensure **pg_cron**, **pg_net** and **Vault** are enabled. Add two entries in Vault: `banana_studio_app_url` with your Vercel production URL, and `banana_studio_cron_secret` with the same `CRON_SECRET` value you saved in Vercel. Then run the following SQL in **SQL Editor**. The secret stays in Vault and is not included in the SQL or GitHub:

```sql
select cron.schedule('banana-image-job-sweep', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'banana_studio_app_url') || '/api/image-job-sweep',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'banana_studio_cron_secret')),
    body := '{}'::jsonb
  );
$$);

select cron.schedule('banana-meta-publish-sweep', '* * * * *', $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'banana_studio_app_url') || '/api/meta/publish-sweep',
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'banana_studio_cron_secret')),
    body := '{}'::jsonb
  );
$$);
```

Replace both placeholders with your own values before running. To verify runs, inspect **Integrations → Cron → Jobs** or query `cron.job_run_details`; inspect `net._http_response` for HTTP errors. Keep `CRON_SECRET` private in both services. Supabase notes that `pg_net` temporarily stores request headers while a request is queued; restrict database access accordingly.

Select **Deploy**. Note your final address, for example `https://your-workspace.vercel.app`. Later changes to environment variables require a new deployment; saving a value alone does not change an existing deployment. If you also use Preview or Development, configure separate test credentials for those environments.

**Checkpoint:** the application opens at your Vercel URL. If it shows **Workspace setup is required**, check the Supabase URL/public key and redeploy before continuing. Users can then save keys in AI settings → Provider keys.

## 6. Connect Google sign-in

1. In Supabase **Authentication**, open the Google provider and copy the project's callback URL.
2. In Google Cloud, configure the OAuth consent screen and create an OAuth client of type **Web application**.
3. Set the Vercel application origin as an authorized JavaScript origin. Set the Supabase callback as an authorized redirect URI.
4. Copy the client ID and client secret into the Supabase Google provider and enable it.
5. In Supabase Auth URL settings, set your Vercel origin as Site URL and allow its application redirect URL. The app returns to that origin after sign-in.
6. If the Google consent app is in testing mode, add your sign-in account as a test user.

Here, **origin** means the beginning of your site address, such as `https://your-workspace.vercel.app`, without a page path. Use your actual address, not this example:

| Field | Value to use |
| --- | --- |
| Google: authorized JavaScript origins | Your Vercel site address |
| Google: authorized redirect URIs | The callback copied from Supabase's Google provider, not your Vercel address |
| Supabase: Site URL | Your Vercel site address |
| Supabase: Redirect URLs | Your exact Vercel origin, which the app uses as its return URL; also add its trailing-`/` form |

Use [Supabase's Google setup instructions](https://supabase.com/docs/guides/auth/social-login/auth-google) for current dashboard labels. These OAuth credentials are separate from Gemini and YouTube API keys. Do not add them to public frontend code.

**Checkpoint:** you can sign in with Google at your deployed app. Application access may still be denied at this stage: the next step authorizes the first owner.

## Connect an Instagram account

The publishing Cron also refreshes connected tokens within seven days of expiry, even when no post is due; keep it enabled so scheduled posts remain authorized.

In the Meta app, enable the Instagram product and **API setup with Instagram login / Business Login settings**. The app must be a Business-type app. Add the Instagram App ID and Instagram App Secret to the new server environment variables above, then register `https://<your-domain>/api/meta/callback` as an exact OAuth redirect URI. The requested permissions are `instagram_business_basic` and `instagram_business_content_publish`. For accounts owned by people who do not have an app role, request the applicable Advanced Access and App Review approvals; for development/testing, add the account as an app tester. This direct Instagram Login flow does not require the user to connect a Facebook Page. Keep the old Facebook Login variables for existing connections and scheduled jobs; the app selects the correct token and Graph API host for each account. If the new credentials are absent, the connection button falls back to the existing Facebook Login flow. In Meta app settings, add a privacy policy URL and set **Data Deletion Request URL** to `https://<your-domain>/api/meta/data-deletion`. Apply all migrations in order, including both multi-account migrations, and keep the Supabase Cron jobs enabled. Open a gallery item and select **Schedule Instagram** to plan an image post, Reel or Story for one or more selected accounts in one action. **Automatic publishing** is configured separately per account and starts disabled. Queued work can be cancelled before publishing. At the scheduled time the web app starts the job and checks the media container until Meta finishes processing; private gallery files are provided through time-limited signed access.

## 7. Activate your owner account

1. Sign in to the deployed app with your own Google account **once**, so Supabase creates your user and profile.
2. In Supabase **Authentication → Users**, confirm that this account exists.
3. Open [bootstrap-owner.sql](../../scripts/bootstrap-owner.sql), copy it to a **new SQL Editor query**, and change only `replace-me@example.invalid` to your own verified, lowercase email address.
4. Run it in **your** Supabase project's SQL Editor. Do not commit the edited script or your email to the repository.
5. Refresh/sign in again. You should now have administrator access. Invite other users from the app's administration controls as needed.

The script deliberately refuses its placeholder and unverified/nonexistent accounts. Registration alone never creates an administrator.

**Checkpoint:** you can open the gallery and admin controls. An uninvited account still has no application access.

## 8. Check the complete workspace

1. Open **AI settings**. Select a text provider whose key you configured. The default is Opus 5.5 / Medium and requires Anthropic or OpenRouter.
2. Select a configured image model. For example, choose GPT Image 2.5 with your OpenAI key.
3. Submit one test image with your own prompt. This is a real provider request and uses your provider's balance.
4. Verify that the result finishes, stays in the gallery after refresh and can be downloaded.
5. Check that Vercel lists the `banana-image-jobs` queue trigger. In Supabase Cron, confirm that both `banana-image-job-sweep` and `banana-meta-publish-sweep` run successfully.
6. If using YouTube, add all keys described in the [YouTube feature table](models.md#video-and-youtube), then test lookup and analysis separately.

Your web workspace is now usable from its URL on Windows, Mac and mobile browsers. It is independent of the standalone desktop database. As its owner, monitor provider usage, storage, backups and hosting limits.

## Troubleshooting

| What you see | Check / next action |
| --- | --- |
| Scheduled work does not run | Check both Supabase Cron jobs, Vault secret names, the Vercel `CRON_SECRET`, and `net._http_response` for HTTP errors. |
| “Workspace setup is required” | Check exact Supabase variable names, the URL and publishable key; redeploy. |
| Google redirect mismatch | Compare your Google redirect URI with the callback shown in Supabase; compare the app origin with Supabase URL settings. |
| Google login succeeds, then access is denied | Sign in once, then run the owner bootstrap with that verified email. Later users need invitations. |
| “Set your verified, lowercase owner email” | Replace the placeholder in the SQL Editor copy, using lowercase and no extra spaces. |
| Missing provider / rejected model | Match the selected model to the [provider table](models.md); check account credits and model access. |
| Job remains queued or cannot save | Check the Vercel queue trigger, Supabase Cron, service-role/server secret setting and Vercel function errors. Keep `media` private and preserve the migration's policies. |
| Provider key save fails | Confirm the latest migration is applied and `BANANA_USER_KEYS_ENCRYPTION_KEY` plus `SUPABASE_SERVICE_ROLE_KEY` are set in Vercel. Saving a personal key does not require a redeploy. |

For code-level work, logs and schema changes, continue with the [developer guide](development.md). See [SECURITY.md](../../SECURITY.md) before sharing logs or screenshots. The app's server configuration and [baseline](../../supabase/migrations/20261019123903_banana_studio_baseline.sql) are the source of truth for its required settings.
