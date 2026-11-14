import type { LogHeader, TickRecord } from './event.js';

export interface LogReader {
  readonly header: LogHeader;
  records(): AsyncIterable<TickRecord>;
}

export interface LogStore {
  append(entry: LogHeader | TickRecord): Promise<void>;
  reader(): LogReader;
}
