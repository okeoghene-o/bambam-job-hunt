// Supabase connection for Bambam's Big Job Hunt.
// Both values come from the Supabase dashboard: Project Settings → API.
// The public ("anon" / "publishable") key is safe to publish: the database's
// row-level security only lets each signed-in person read and write their own row.
// Never put the "service_role" / secret key here.
window.TRACKER_CONFIG = {
  supabaseUrl: "https://ndsvyocshkpxzyqhvfgn.supabase.co",
  supabaseAnonKey: "sb_publishable_VGUeMb2KXX1nEOtSOkM_Rw_XX7XXNb5"
};
