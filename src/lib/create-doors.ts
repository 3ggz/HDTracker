import type { SupabaseClient } from "@supabase/supabase-js";
import { HUGS_TEMPLATE_ID, type DoorTemplate } from "./job-templates";
import type { JobDoor, JobDoorItem } from "./jobs";

// Creates any number of doors with their template equipment in two
// round trips. `error` can come back alongside doors, when the doors
// saved but their equipment didn't.
export async function createDoors(
  supabase: SupabaseClient,
  {
    jobId,
    names,
    floor,
    startPosition,
    template,
  }: {
    jobId: string;
    names: string[];
    floor: string | null;
    startPosition: number;
    template: DoorTemplate;
  },
): Promise<{ doors: JobDoor[]; items: JobDoorItem[]; error: string | null }> {
  // HUGS is hardcoded — its id ("hugs") isn't a uuid, so it can't go
  // in the foreign key column.
  const template_id = template.id === HUGS_TEMPLATE_ID ? null : template.id;
  try {
    const { data: doorRows, error } = await supabase
      .from("job_doors")
      .insert(
        names.map((name, idx) => ({
          job_id: jobId,
          name,
          position: startPosition + idx,
          floor,
          template_id,
        })),
      )
      .select("*");
    if (error || !doorRows) {
      return {
        doors: [],
        items: [],
        error: error?.message ?? "Couldn't add door.",
      };
    }
    const doors = doorRows as JobDoor[];
    if (template.items.length === 0) return { doors, items: [], error: null };

    const { data: items, error: itemsError } = await supabase
      .from("job_door_items")
      .insert(
        doors.flatMap((door) =>
          template.items.map((name, position) => ({
            door_id: door.id,
            name,
            position,
          })),
        ),
      )
      .select("*");
    return {
      doors,
      items: (items ?? []) as JobDoorItem[],
      error: itemsError
        ? `Added, but the equipment failed: ${itemsError.message}`
        : null,
    };
  } catch (e) {
    return {
      doors: [],
      items: [],
      error: e instanceof Error ? e.message : "Couldn't add door.",
    };
  }
}
