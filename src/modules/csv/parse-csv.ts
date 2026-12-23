import { parse, type InfoRecord } from "csv-parse";
import { pipeline } from "node:stream";
import { decodeUtf8 } from "../../shared/decode-utf8";

export interface CsvRow {
  type: "row";
  line: number;
  record: Record<string, string>;
  error?: string;
}

export interface CsvHeader {
  type: "header";
  columns: string[];
  originalColumns: string[];
}

type ParsedRecord = { record: string[]; info: InfoRecord };

export async function* parseCsv(
  source: AsyncIterable<Uint8Array>,
): AsyncGenerator<CsvHeader | CsvRow> {
  const parser = parse({
    info: true,
    relax_column_count: true,
    relax_quotes: true,
    skip_empty_lines: true,
  });

  pipeline(decodeUtf8(source), parser, () => {});

  let header: string[] | undefined;

  for await (const { record, info } of parser as AsyncIterable<ParsedRecord>) {
    if (header === undefined) {
      // Records are keyed by these normalized names so they match the preset
      // columns, both in the header check and in schema validation
      const columns = record.map((str) => str.trim().toLowerCase());
      header = columns;

      yield {
        type: "header",
        originalColumns: record,
        columns,
      };
      continue;
    }

    if (record.length !== header.length) {
      yield {
        type: "row",
        line: info.lines,
        record: {},
        error: `Expected ${header.length} columns, found ${record.length}`,
      };
      continue;
    }

    const row: Record<string, string> = {};
    for (const [i, name] of header.entries()) {
      row[name] = record[i] ?? "";
    }
    yield { type: "row", line: info.lines, record: row };
  }
}
