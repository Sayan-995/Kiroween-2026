import type { LogHeader, LogReader, LogStore, TickRecord } from '@game2/contracts';

export function createMemoryLogStore(): LogStore {
  let header: LogHeader | undefined;
  const records: TickRecord[] = [];
  return {
    async append(entry: LogHeader | TickRecord): Promise<void> {
      if ('logFormatVersion' in entry) {
        if (header !== undefined) throw new Error('Log header has already been appended');
        header = entry;
        return;
      }
      if (header === undefined) throw new Error('Log header must be appended before tick records');
      records.push(entry);
    },
    reader(): LogReader {
      if (header === undefined) throw new Error('Log header has not been appended');
      const capturedHeader = header;
      const capturedRecords = records.slice();
      return {
        header: capturedHeader,
        async *records(): AsyncIterable<TickRecord> {
          for (const record of capturedRecords) yield record;
        },
      };
    },
  };
}
