// Where the portal finds its data service before anyone signs in.
// The Apps Script /exec link is kept in Supabase (table kea_config, key "service_url"), not in this repo.
// To move to another Supabase project, change these two values: the project URL and its publishable key
// (Supabase dashboard → Project Settings → API). The publishable key is meant to be public; the table
// only lets it read the one row, and only the dashboard can change it.
export const SUPABASE = {
  url: 'https://vjakvbaxkspozyplpnan.supabase.co',
  key: 'sb_publishable_qVSvP7DYEKpgP_YcfKvszQ_42Q_r5jE'
};

// The Code.gs version this site expects (SERVICE_VERSION in apps-script/Code.gs).
export const SERVICE_VERSION = '2026-12-21a';
