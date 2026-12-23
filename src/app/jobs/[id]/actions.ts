"use server";

import "server-only";
import { createClient } from "@/lib/supabase/server";
import { isAdminEmail } from "@/lib/admin";

// Door delete as a server action. Mirrors deleteVehicleAction:
// .select("id") catches silent RLS-filtered deletes (where the
// query "succeeds" with error: null but affects zero rows).
export type DeleteResult = { ok: true } | { ok: false; error: string };

export async function deleteDoorAction(doorId: string): Promise<DeleteResult> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_doors")
    .delete()
    .eq("id", doorId)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) {
    return {
      ok: false,
      error:
        "Database didn't report an error but no rows were affected — RLS may have filtered, or the row was already gone.",
    };
  }
  return { ok: true };
}

// Admin-only — job deletion cascades through doors / items / photos
// / panels / site map / annotations, which is destructive enough that
// only the admin set should have the trigger. RLS on jobs is still
// permissive (per the project's "leave RLS alone for now" rule), so
// the gate is enforced here in the server action.
export async function deleteJobAction(jobId: string): Promise<DeleteResult> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!isAdminEmail(user?.email)) {
      return { ok: false, error: "Only admins can delete jobs." };
    }
    const { data, error } = await supabase
      .from("jobs")
      .delete()
      .eq("id", jobId)
      .select("id");
    if (error) return { ok: false, error: error.message };
    if (!data || data.length === 0) {
      return {
        ok: false,
        error:
          "Database didn't report an error but no rows were affected. Try signing out and back in.",
      };
    }
    return { ok: true };
  } catch (err) {
    console.error("deleteJobAction failed", err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Unexpected server error.",
    };
  }
}

// Re-insert a soft-deleted door item exactly as it was. Used by the
// inline 'Undo' banner that appears after the user taps Remove on
// an item row. New uuid + created_at; everything else preserved off
// the snapshot.
export type RestoreDoorItemSnapshot = {
  door_id: string;
  name: string;
  note: string | null;
  ip_address?: string | null;
  mac_address?: string | null;
  position: number;
  completed_at: string | null;
  photo_storage_path: string | null;
  photo_uploaded_at: string | null;
};

export type RestoreDoorItemResult =
  | { ok: true; itemId: string }
  | { ok: false; error: string };

export async function restoreDoorItemAction(
  snapshot: RestoreDoorItemSnapshot,
): Promise<RestoreDoorItemResult> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_door_items")
    .insert({
      door_id: snapshot.door_id,
      name: snapshot.name,
      note: snapshot.note,
      ip_address: snapshot.ip_address ?? null,
      mac_address: snapshot.mac_address ?? null,
      position: snapshot.position,
      completed_at: snapshot.completed_at,
      photo_storage_path: snapshot.photo_storage_path,
      photo_uploaded_at: snapshot.photo_uploaded_at,
    })
    .select("id")
    .single();
  if (error || !data) {
    return { ok: false, error: error?.message ?? "Couldn't restore item." };
  }
  return { ok: true, itemId: data.id };
}

export async function deleteDoorItemAction(
  itemId: string,
): Promise<DeleteResult> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_door_items")
    .delete()
    .eq("id", itemId)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data || data.length === 0) {
    return { ok: false, error: "No rows were affected." };
  }
  return { ok: true };
}

// Re-creates a door (and its items, door-level photos, item-level
// photos, and panel links) from a snapshot captured just before
// deletion. New UUIDs are minted across the board — the originals are
// gone — but storage objects in the bucket persist through cascade
// deletes, so re-inserting rows that point at the same storage_path
// resurrects the photos intact.
export type RestoreDoorInput = {
  jobId: string;
  door: {
    name: string;
    notes: string | null;
    floor: string | null;
    position: number;
    tested_at: string | null;
    template_id: string | null;
  };
  items: {
    originalId: string;
    name: string;
    note: string | null;
    ip_address: string | null;
    mac_address: string | null;
    photo_storage_path: string | null;
    photo_uploaded_at: string | null;
    completed_at: string | null;
    position: number;
  }[];
  itemPhotos: {
    originalItemId: string;
    storage_path: string;
    caption: string | null;
    position: number;
  }[];
  jobPhotos: {
    storage_path: string;
    caption: string | null;
  }[];
  panelIds: string[];
};

export type RestoreDoorResult =
  | {
      ok: true;
      doorId: string;
      itemIdMap: Record<string, string>;
    }
  | { ok: false; error: string };

export async function restoreDoorAction(
  input: RestoreDoorInput,
): Promise<RestoreDoorResult> {
  const supabase = await createClient();

  const { data: newDoor, error: doorError } = await supabase
    .from("job_doors")
    .insert({
      job_id: input.jobId,
      name: input.door.name,
      notes: input.door.notes,
      floor: input.door.floor,
      position: input.door.position,
      tested_at: input.door.tested_at,
      template_id: input.door.template_id,
    })
    .select("id")
    .single();
  if (doorError || !newDoor) {
    return {
      ok: false,
      error: doorError?.message ?? "Couldn't restore the door.",
    };
  }

  const itemIdMap: Record<string, string> = {};
  if (input.items.length > 0) {
    const rows = input.items.map((it) => ({
      door_id: newDoor.id,
      name: it.name,
      note: it.note,
      ip_address: it.ip_address,
      mac_address: it.mac_address,
      photo_storage_path: it.photo_storage_path,
      photo_uploaded_at: it.photo_uploaded_at,
      completed_at: it.completed_at,
      position: it.position,
    }));
    const { data: insertedItems, error: itemsError } = await supabase
      .from("job_door_items")
      .insert(rows)
      .select("id");
    if (itemsError || !insertedItems) {
      return {
        ok: false,
        error: `Door restored, but its items failed: ${itemsError?.message ?? "unknown error"}`,
      };
    }
    insertedItems.forEach((row, idx) => {
      itemIdMap[input.items[idx].originalId] = row.id;
    });
  }

  // The three follow-up inserts are independent of each other —
  // run them in parallel and surface the first failure instead of
  // silently returning ok with a partial restore.
  const followUps: PromiseLike<{ error: { message: string } | null }>[] = [];

  if (input.itemPhotos.length > 0) {
    const photoRows = input.itemPhotos
      .map((p) => ({
        item_id: itemIdMap[p.originalItemId],
        storage_path: p.storage_path,
        caption: p.caption,
        position: p.position,
      }))
      .filter((r) => r.item_id);
    if (photoRows.length > 0) {
      followUps.push(
        supabase.from("job_door_item_photos").insert(photoRows),
      );
    }
  }

  if (input.jobPhotos.length > 0) {
    const photoRows = input.jobPhotos.map((p) => ({
      job_id: input.jobId,
      door_id: newDoor.id,
      storage_path: p.storage_path,
      caption: p.caption,
    }));
    followUps.push(supabase.from("job_photos").insert(photoRows));
  }

  if (input.panelIds.length > 0) {
    const linkRows = input.panelIds.map((panel_id, idx) => ({
      panel_id,
      door_id: newDoor.id,
      position: idx,
    }));
    followUps.push(supabase.from("job_panel_doors").insert(linkRows));
  }

  if (followUps.length > 0) {
    const results = await Promise.all(followUps);
    const firstError = results.find((r) => r.error)?.error;
    if (firstError) {
      return {
        ok: false,
        error: `Door and items restored, but some photos or panel links failed: ${firstError.message}`,
      };
    }
  }

  return { ok: true, doorId: newDoor.id, itemIdMap };
}
