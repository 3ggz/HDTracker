import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Job,
  JobDoor,
  JobDoorItem,
  JobDoorItemPhoto,
  JobPanel,
  JobPanelDoor,
  JobPanelPhoto,
} from "./jobs";
import type { JobPhoto, JobSiteMap } from "./job-photos";

// The API returns at most this many rows per request, without saying
// that it stopped early.
const PAGE_SIZE = 1000;

type Page<T> = PromiseLike<{
  data: T[] | null;
  error: { message: string } | null;
}>;

export type Rows<T> = { data: T[]; error: string | null };

export async function fetchAllRows<T>(
  page: (from: number, to: number) => Page<T>,
): Promise<Rows<T>> {
  const data: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const res = await page(from, from + PAGE_SIZE - 1);
    if (res.error) return { data, error: res.error.message };
    data.push(...(res.data ?? []));
    if ((res.data?.length ?? 0) < PAGE_SIZE) return { data, error: null };
  }
}

// These filter through the foreign keys instead of listing ids. A list
// means waiting for the previous query first, and on a big job it makes
// a URL long enough to be rejected, so photos silently vanish.

export function fetchDoors(supabase: SupabaseClient, jobId: string) {
  return fetchAllRows<JobDoor>((from, to) =>
    supabase
      .from("job_doors")
      .select("*")
      .eq("job_id", jobId)
      .order("floor", { ascending: true, nullsFirst: false })
      .order("position", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id")
      .range(from, to),
  );
}

export function fetchItems(supabase: SupabaseClient, jobId: string) {
  return fetchAllRows<JobDoorItem>((from, to) =>
    supabase
      .from("job_door_items")
      .select("*, job_doors!inner()")
      .eq("job_doors.job_id", jobId)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id")
      .range(from, to),
  );
}

export function fetchItemPhotos(supabase: SupabaseClient, jobId: string) {
  return fetchAllRows<JobDoorItemPhoto>((from, to) =>
    supabase
      .from("job_door_item_photos")
      .select("*, job_door_items!inner(job_doors!inner())")
      .eq("job_door_items.job_doors.job_id", jobId)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id")
      .range(from, to),
  );
}

export function fetchPhotos(supabase: SupabaseClient, jobId: string) {
  return fetchAllRows<JobPhoto>((from, to) =>
    supabase
      .from("job_photos")
      .select("*")
      .eq("job_id", jobId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

export async function fetchJob(
  supabase: SupabaseClient,
  jobId: string,
): Promise<Job | null> {
  const { data } = await supabase
    .from("jobs")
    .select("*")
    .eq("id", jobId)
    .maybeSingle();
  return data as Job | null;
}

// Everything the job editor shows, in one parallel round.
export async function fetchJobBundle(supabase: SupabaseClient, jobId: string) {
  const [
    job,
    doors,
    items,
    itemPhotos,
    photos,
    panels,
    panelDoors,
    panelPhotos,
    siteMaps,
  ] = await Promise.all([
    fetchJob(supabase, jobId),
    fetchDoors(supabase, jobId),
    fetchItems(supabase, jobId),
    fetchItemPhotos(supabase, jobId),
    fetchPhotos(supabase, jobId),
    fetchAllRows<JobPanel>((from, to) =>
      supabase
        .from("job_panels")
        .select("*")
        .eq("job_id", jobId)
        .order("position", { ascending: true })
        .order("created_at", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<JobPanelDoor>((from, to) =>
      supabase
        .from("job_panel_doors")
        .select("*, job_panels!inner()")
        .eq("job_panels.job_id", jobId)
        .order("position", { ascending: true })
        .order("door_id")
        .range(from, to),
    ),
    fetchAllRows<JobPanelPhoto>((from, to) =>
      supabase
        .from("job_panel_photos")
        .select("*, job_panels!inner()")
        .eq("job_panels.job_id", jobId)
        .order("position", { ascending: true })
        .order("created_at", { ascending: true })
        .range(from, to),
    ),
    fetchAllRows<JobSiteMap>((from, to) =>
      supabase
        .from("job_site_maps")
        .select("*")
        .eq("job_id", jobId)
        .order("position", { ascending: true })
        .order("created_at", { ascending: true })
        .range(from, to),
    ),
  ]);
  return {
    job,
    doors,
    items,
    itemPhotos,
    photos,
    panels,
    panelDoors,
    panelPhotos,
    siteMaps,
  };
}
