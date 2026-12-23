type Row = { id: string };

export type WriteResult<T> =
  | { ok: true; row: T }
  | { ok: false; error: string };

type InFlight<T> = { confirmed: T; pending: number; tail: Promise<unknown> };

// Saves edits to rows in a list so that quick successive taps can't
// overwrite each other.
//
// Writes to one row go out in order, and the server's copy only lands
// on screen once that row has nothing left in flight. Otherwise the
// reply to the first of two quick taps would briefly undo the second.
export function createRowSaver<T extends Row>({
  write,
  replaceRow,
  onError,
}: {
  write: (id: string, patch: Partial<T>) => Promise<WriteResult<T>>;
  replaceRow: (id: string, update: (current: T) => T) => void;
  onError: (message: string) => void;
}) {
  const inFlight = new Map<string, InFlight<T>>();

  // `optimistic` shows the change before the server answers, and rolls
  // back if it fails. Leave it off for typed text: on failure the
  // field keeps what was typed, whereas a rollback would erase it.
  async function save(
    row: T,
    patch: Partial<T>,
    { optimistic = false }: { optimistic?: boolean } = {},
  ): Promise<boolean> {
    const entry = inFlight.get(row.id) ?? {
      confirmed: row,
      pending: 0,
      tail: Promise.resolve(),
    };
    inFlight.set(row.id, entry);
    entry.pending++;
    if (optimistic) replaceRow(row.id, (current) => ({ ...current, ...patch }));

    const attempt = entry.tail.then(async (): Promise<WriteResult<T>> => {
      try {
        return await write(row.id, patch);
      } catch (e) {
        return {
          ok: false,
          error: e instanceof Error ? e.message : "Couldn't save.",
        };
      }
    });
    entry.tail = attempt;
    const result = await attempt;

    if (result.ok) entry.confirmed = result.row;
    entry.pending--;
    if (entry.pending === 0) {
      inFlight.delete(row.id);
      replaceRow(row.id, () => entry.confirmed);
    }
    if (!result.ok) onError(result.error);
    return result.ok;
  }

  return { save, isSaving: (id: string) => inFlight.has(id) };
}
