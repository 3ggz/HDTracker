import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { JobDetailClient } from "@/components/JobDetailClient";
import { fetchAllRows, fetchJobBundle } from "@/lib/job-queries";
import { getSessionUser } from "@/lib/supabase/session";
import { isAdminEmail } from "@/lib/admin";
import { firstNameFromEmail } from "@/lib/email";
import { fetchMapRotations } from "@/lib/map-rotation";

export default async function JobDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const [
    user,
    bundle,
    activityEmails,
    { data: knownEmails },
    { data: jobsWithManualWorkers },
  ] = await Promise.all([
    getSessionUser(supabase),
    fetchJobBundle(supabase, id),
    // Everyone who touched this job, oldest first.
    fetchAllRows<{ user_email: string }>((from, to) =>
      supabase
        .from("job_activity")
        .select("user_email")
        .eq("job_id", id)
        .not("user_email", "is", null)
        .order("created_at", { ascending: true })
        .order("id")
        .range(from, to),
    ),
    // Names for the Worked-on suggestions: everyone with an account,
    // plus anyone typed in by hand on any job.
    supabase.from("known_emails").select("email"),
    supabase
      .from("jobs")
      .select("manual_workers")
      .neq("manual_workers", "{}"),
  ]);
  const isAdmin = isAdminEmail(user?.email);
  const { job } = bundle;
  if (!job) notFound();

  // Derived "worked on" — first-seen-first order so the original
  // author leads the list. Lowercased for dedupe; we keep the
  // first-seen casing for display via firstNameFromEmail downstream.
  const derivedWorkers: string[] = [];
  {
    const seen = new Set<string>();
    for (const row of activityEmails.data) {
      const email = row.user_email.trim();
      if (!email) continue;
      const key = email.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      derivedWorkers.push(email);
    }
  }

  // Deduped by lowercase, first-seen casing kept, sorted for a steady
  // dropdown.
  const memberSuggestions: string[] = [];
  {
    const seen = new Set<string>();
    const pushUnique = (raw: string) => {
      const name = raw.trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      memberSuggestions.push(name);
    };
    for (const row of knownEmails ?? []) {
      pushUnique(firstNameFromEmail(row.email as string));
    }
    for (const email of derivedWorkers) pushUnique(firstNameFromEmail(email));
    for (const row of jobsWithManualWorkers ?? []) {
      const list = row.manual_workers as string[] | null;
      for (const name of list ?? []) pushUnique(name);
    }
    memberSuggestions.sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" }),
    );
  }

  // How each of this job's PDFs is turned. Keyed by storage path, so
  // the primary map and the extras resolve through one lookup.
  const mapRotations = await fetchMapRotations(supabase, [
    job.site_map_path,
    ...bundle.siteMaps.data.map((m) => m.storage_path),
  ].filter((p): p is string => !!p));

  return (
    <>
      <header className="sticky top-0 z-10 flex items-center gap-1.5 border-b border-neutral-200 bg-neutral-50/80 px-3 py-2 backdrop-blur dark:border-neutral-800 dark:bg-neutral-950/80 print:hidden">
        <Link
          href="/jobs"
          aria-label="Back"
          className="-ml-1 flex h-10 w-10 items-center justify-center rounded-full active:bg-neutral-200/60 dark:active:bg-neutral-800/60"
        >
          <svg
            className="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </Link>
        <h1 className="truncate flex-1 text-base font-semibold tracking-tight">
          {job.name}
        </h1>
        {(job.site_map_path || job.site_map_url) &&
          (() => {
            // Prefer the in-app editor when there's an uploaded PDF
            // (annotation tools, page nav, the works). Fall back to
            // opening the external link when that's all we have.
            const isExternal = !job.site_map_path && !!job.site_map_url;
            const href = job.site_map_path
              ? `/jobs/${job.id}/map`
              : (job.site_map_url as string);
            return (
              <a
                href={href}
                {...(isExternal
                  ? { target: "_blank", rel: "noopener noreferrer" }
                  : {})}
                aria-label="View site map"
                className="flex h-8 items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 text-xs font-medium text-neutral-700 active:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:active:bg-neutral-800"
              >
                <svg
                  className="h-3.5 w-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 20l-5.4-2.7A2 2 0 0 1 2.5 15.5V5.2a1 1 0 0 1 1.5-.9L9 7" />
                  <path d="M9 7v13" />
                  <path d="M9 7l6-3 6 3" />
                  <path d="M21 4.2v10.3a2 2 0 0 1-1.1 1.8L15 19" />
                  <path d="M15 7v13" />
                </svg>
                Map
              </a>
            );
          })()}
        <Link
          href={`/jobs/${job.id}/quickview`}
          className="flex h-8 items-center rounded-md border border-neutral-200 bg-white px-2 text-xs font-medium text-neutral-700 active:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:active:bg-neutral-800"
        >
          Quick view
        </Link>
        <Link
          href={`/jobs/${job.id}/print`}
          className="flex h-8 items-center rounded-md border border-neutral-200 bg-white px-2 text-xs font-medium text-neutral-700 active:bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300 dark:active:bg-neutral-800"
        >
          PDF
        </Link>
      </header>

      <JobDetailClient
        initialJob={job}
        initialDoors={bundle.doors.data}
        initialItems={bundle.items.data}
        initialPhotos={bundle.photos.data}
        initialPanels={bundle.panels.data}
        initialPanelDoors={bundle.panelDoors.data}
        initialItemPhotos={bundle.itemPhotos.data}
        initialPanelPhotos={bundle.panelPhotos.data}
        initialExtraSiteMaps={bundle.siteMaps.data}
        initialMapRotations={mapRotations}
        initialDerivedWorkers={derivedWorkers}
        initialMemberSuggestions={memberSuggestions}
        doorsLoadError={bundle.doors.error}
        itemsLoadError={bundle.items.error}
        photosLoadError={bundle.photos.error}
        canDeleteJob={isAdmin}
      />
    </>
  );
}
