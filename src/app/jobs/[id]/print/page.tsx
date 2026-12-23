import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { JobPrintView } from "@/components/JobPrintView";
import {
  fetchDoors,
  fetchItems,
  fetchJob,
  fetchPhotos,
} from "@/lib/job-queries";

export default async function JobPrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const [job, doors, items, photos] = await Promise.all([
    fetchJob(supabase, id),
    fetchDoors(supabase, id),
    fetchItems(supabase, id),
    fetchPhotos(supabase, id),
  ]);

  if (!job) notFound();

  const itemPhotoPaths = items.data
    .map((it) => it.photo_storage_path)
    .filter((p): p is string => Boolean(p));

  return (
    <JobPrintView
      job={job}
      doors={doors.data.toSorted((a, b) => a.position - b.position)}
      items={items.data}
      photos={photos.data.toReversed()}
      itemPhotoPaths={itemPhotoPaths}
    />
  );
}
