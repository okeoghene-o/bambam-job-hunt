# Bambam's Big Job Hunt

A personal job-search tracker for a CAD 100k+ role in Canada: applications board, follow-up reminders, interview prep and story bank, wins wall, the 13-week plan and the weekly hours split.

It's a plain static site (HTML, CSS, JavaScript) hosted on GitHub Pages. Sign-in and data storage use a free [Supabase](https://supabase.com) project. Each person's data is private to their own login.

## One-time setup

### 1. Create the database (Supabase, free)
1. Sign up at supabase.com and create a **New project** (any name, e.g. `bambam-job-hunt`; pick a region near the user, e.g. Canada Central). Save the database password somewhere safe.
2. Open **SQL Editor → New query**, paste everything in [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. Open **Authentication → URL Configuration**:
   - **Site URL**: `https://okeoghene-o.github.io/bambam-job-hunt/`
   - **Redirect URLs**: add the same address.
4. Open **Project Settings → API** (or **API Keys**) and copy:
   - the **Project URL**
   - the **anon / publishable** key (never the `service_role` / secret key)

### 2. Connect the app
Put those two values in [`config.js`](config.js) and commit. The public key is safe in a public repo: row-level security only lets each signed-in person read and write their own data.

### 3. Turn on hosting (GitHub Pages)
In this repo: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**. After a minute the app is live at https://okeoghene-o.github.io/bambam-job-hunt/.

### 4. Create Bambam's account, then lock sign-ups
1. Bambam opens the app, chooses **Create an account**, and confirms her email.
2. In Supabase: **Authentication → Sign In / Providers → Email** (or **Authentication → Settings**), turn **off "Allow new users to sign up"**. Nobody else can then create an account on this app.
3. To bring over older data, use **Account → Restore from a backup** in the app and pick the backup `.json` file.

## Using it on a phone
Open the address in Safari (iPhone) or Chrome (Android) and choose **Add to Home Screen**. It opens like an app.

## Backups
**Account → Download a backup** saves everything as a `.json` file. **Restore from a backup** can add a backup to what's there or replace it.

## Files
- `index.html` – page structure
- `styles.css` – pink and lilac theme, light and dark
- `app.js` – app logic, sign-in and saving
- `config.js` – Supabase connection details
- `supabase/schema.sql` – database table and access rules
