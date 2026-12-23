import type { Readable } from "node:stream";
import type { Processor } from "../../shared/processor";
import type { CsvResult, Preset, InvalidRow } from "./types";
import { parseCsv } from "./parse-csv";
import { validateRow } from "./validate-row";
import { checkHeader } from "./check-header";
import { InvalidCsvHeaderError } from "../../shared/errors";

// Caps the sample size only; invalidRows keeps counting past it
const INVALID_SAMPLE_LIMIT = 50;

/**
 * Streams CSV rows, validates each one with the preset schema and feeds
 * valid rows to the preset analyzer. Invalid rows are counted and the first
 * ones are kept as a sample (line and reasons, never their data).
 * State is created per call, so one instance can process several files.
 * Stream and analyzer errors are not caught: they reject the promise.
 */
export class CsvProcessor<TRow> implements Processor<CsvResult> {
  constructor(private readonly preset: Preset<TRow>) {}

  async process(input: Readable): Promise<CsvResult> {
    let validRows = 0;
    let invalidRows = 0;
    const invalidSample: InvalidRow[] = [];
    const analyzer = this.preset.createAnalyzer();

    function registerInvalidRow(line: number, reasons: string[]): void {
      invalidRows++;

      if (invalidSample.length < INVALID_SAMPLE_LIMIT) {
        invalidSample.push({ line, reasons });
      }
    }

    let headerSeen = false;

    for await (const row of parseCsv(input)) {
      if (row.type === "header") {
        const { duplicated, missing } = checkHeader(
          row.columns,
          this.preset.columns,
        );
        headerSeen = true;
        if (duplicated.length > 0 || missing.length > 0) {
          const details = {
            missing,
            duplicated,
            expected: [...this.preset.columns],
            received: row.originalColumns,
          };
          throw new InvalidCsvHeaderError(this.preset.name, details);
        }

        continue;
      }

      // Malformed rows come with an empty record, so schema validation
      // would report misleading reasons; the parser message is the only one
      if (row.error !== undefined) {
        registerInvalidRow(row.line, [row.error]);
        continue;
      }

      const result = validateRow(this.preset.schema, row.record);

      if (!result.success) {
        registerInvalidRow(row.line, result.reasons);
        continue;
      }

      validRows++;
      analyzer.add(result.data);
    }

    if (!headerSeen) {
      throw new InvalidCsvHeaderError(this.preset.name, {
        missing: [...this.preset.columns],
        duplicated: [],
        expected: [...this.preset.columns],
        received: [],
      });
    }

    return {
      kind: "csv",
      preset: this.preset.name,
      totalRows: validRows + invalidRows,
      validRows,
      invalidRows,
      invalidSample,
      metrics: analyzer.finish(),
    };
  }
}
