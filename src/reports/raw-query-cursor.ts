import type { DataSource } from 'typeorm';

type Row = Record<string, unknown>;

/**
 * Opens a pg cursor for a parameterised raw SQL query and returns its rows as
 * an async iterable (constant memory).
 *
 * The first row is read before this resolves: pg reports SQL errors on the
 * first read, and a caller streaming a file must learn about them before it
 * sends response headers. The connection is released when iteration ends or
 * fails, or when the optional AbortSignal fires (e.g. client disconnected).
 */
export async function openRawQueryCursor(
  dataSource: DataSource,
  sql: string,
  params: unknown[],
  opts: { mapRow?: (raw: Row) => Row; signal?: AbortSignal } = {},
): Promise<AsyncIterable<Row>> {
  const runner = dataSource.createQueryRunner('slave');
  let cursor: Awaited<ReturnType<typeof runner.stream>> | undefined;

  const close = async () => {
    if (cursor && !cursor.destroyed) cursor.destroy();
    if (!runner.isReleased) await runner.release();
  };

  let rows: AsyncIterator<unknown>;
  let first: IteratorResult<unknown>;
  try {
    cursor = await runner.stream(sql, params);
    rows = cursor[Symbol.asyncIterator]();
    first = await rows.next();
  } catch (error) {
    await close();
    throw error;
  }

  opts.signal?.addEventListener('abort', () => void close(), { once: true });
  const map = (raw: unknown): Row => (opts.mapRow ? opts.mapRow(raw as Row) : (raw as Row));

  return (async function* () {
    try {
      if (opts.signal?.aborted || first.done) return;
      yield map(first.value);
      for (let next = await rows.next(); !next.done; next = await rows.next()) {
        yield map(next.value);
      }
    } finally {
      await close();
    }
  })();
}
