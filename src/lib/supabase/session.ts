import type { SupabaseClient } from "@supabase/supabase-js";

// Who is signed in, for routing and for deciding what to show.
//
// Verifies the session token's signature locally when the project uses
// asymmetric signing keys, instead of asking the auth server on every
// page and prefetch; with a legacy shared secret it falls back to
// asking. Use auth.getUser() in anything that performs a privileged
// action, since that also notices an account deleted moments ago.
export async function getSessionUser(
  supabase: SupabaseClient,
): Promise<{ id: string; email: string | undefined } | null> {
  const { data } = await supabase.auth.getClaims();
  if (!data) return null;
  return { id: data.claims.sub, email: data.claims.email };
}
