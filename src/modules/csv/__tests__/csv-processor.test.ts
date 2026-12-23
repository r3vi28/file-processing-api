import { Readable } from "node:stream";
import { z } from "zod";
import { InvalidCsvHeaderError } from "../../../shared/errors";
import { CsvProcessor } from "../csv-processor";
import { toNumber } from "../transformers";
import type { Analyzer, CsvResult, Metric, Preset } from "../types";

// A fake preset built only for these tests; the real ones come in units 3.7-3.8.
type Person = { name: string; age: number };

const AGE_RANGE = "Must be between 0 and 120";

const personSchema = z.object({
  name: z.string().min(1, "Required"),
  age: z
    .string()
    .transform((value, ctx) => {
      const age = toNumber(value);
      if (age === null) {
        ctx.addIssue({ code: "custom", message: "Expected a number" });
        return z.NEVER;
      }
      return age;
    })
    .pipe(z.number().min(0, AGE_RANGE).max(120, AGE_RANGE)),
});

// Counts the rows it receives and averages their ages. A row named "boom" is
// valid for the schema but makes it throw, to simulate a bug in a preset.
function createPersonAnalyzer(): Analyzer<Person> {
  let count = 0;
  let ageSum = 0;

  return {
    add(row) {
      if (row.name === "boom") {
        throw new Error("boom");
      }
      count += 1;
      ageSum += row.age;
    },
    finish(): Metric[] {
      return [
        { type: "number", label: "Rows analyzed", value: count },
        {
          type: "number",
          label: "Average age",
          value: count === 0 ? null : ageSum / count,
        },
      ];
    },
  };
}

const personPreset: Preset<Person> = {
  name: "people",
  description: "Test preset with a name and an age",
  columns: ["name", "age"],
  schema: personSchema,
  createAnalyzer: createPersonAnalyzer,
};

function csv(...rows: string[]): string {
  return ["name,age", ...rows].join("\n") + "\n";
}

function source(text: string): Readable {
  return Readable.from([Buffer.from(text)]);
}

// one character per chunk, so two runs at the same time interleave
function slowSource(text: string): Readable {
  return Readable.from([...text].map((char) => Buffer.from(char)));
}

function processText(text: string): Promise<CsvResult> {
  return new CsvProcessor(personPreset).process(source(text));
}

function metric(result: CsvResult, label: string): Metric | undefined {
  return result.metrics.find((item) => item.label === label);
}

function invalidRows(count: number): string[] {
  return Array.from({ length: count }, () => ",30");
}

describe("CsvProcessor", () => {
  describe("result", () => {
    it("returns a csv result for a file where every row is valid", async () => {
      const result = await processText(csv("Ana,30", "Luis,25"));

      expect(result).toMatchObject({
        kind: "csv",
        preset: "people",
        totalRows: 2,
        validRows: 2,
        invalidRows: 0,
        invalidSample: [],
      });
    });

    it("counts valid and invalid rows and samples the invalid ones without their values", async () => {
      const result = await processText(
        csv("Ana,30", ",25", "Luis,25", "Eva,-1", "Sara,40"),
      );

      expect(result).toMatchObject({
        kind: "csv",
        preset: "people",
        totalRows: 5,
        validRows: 3,
        invalidRows: 2,
      });
      // toEqual: no other fields (such as the row values) are allowed
      expect(result.invalidSample).toEqual([
        { line: 3, reasons: ["name: Required"] },
        { line: 5, reasons: [`age: ${AGE_RANGE}`] },
      ]);
    });
  });

  describe("row count", () => {
    it("does not count the header", async () => {
      const result = await processText(csv("Ana,30", "Luis,25", "Eva,40"));

      expect(result.totalRows).toBe(3);
    });

    it("does not count blank lines", async () => {
      const result = await processText("name,age\nAna,30\n\nLuis,25\n");

      expect(result.totalRows).toBe(2);
    });

    it("counts a record with a quoted line break once", async () => {
      const result = await processText(csv('"Ana\nMaria",30'));

      expect(result).toMatchObject({ totalRows: 1, validRows: 1 });
    });
  });

  describe("invalid rows", () => {
    it("samples a row that fails the schema with its validation reasons", async () => {
      const result = await processText(csv("Ana,30", "Luis,abc", "Eva,40"));

      expect(result).toMatchObject({ validRows: 2, invalidRows: 1 });
      expect(result.invalidSample).toEqual([
        { line: 3, reasons: ["age: Expected a number"] },
      ]);
    });

    it("samples a malformed row with the parser message as its only reason", async () => {
      const result = await processText(csv("Ana", "Luis,25"));

      expect(result).toMatchObject({ validRows: 1, invalidRows: 1 });
      expect(result.invalidSample).toEqual([
        { line: 2, reasons: ["Expected 2 columns, found 1"] },
      ]);
    });

    it("counts a row with several errors once and keeps all its reasons", async () => {
      const result = await processText(csv(",-5"));

      expect(result.invalidRows).toBe(1);
      expect(result.invalidSample).toEqual([
        { line: 2, reasons: ["name: Required", `age: ${AGE_RANGE}`] },
      ]);
    });
  });

  describe("invalid-row sample", () => {
    it("keeps all invalid rows when there are exactly 50", async () => {
      const result = await processText(csv(...invalidRows(50)));

      expect(result.invalidRows).toBe(50);
      expect(result.invalidSample).toHaveLength(50);
    });

    it("counts all invalid rows but keeps only the first 50", async () => {
      const result = await processText(csv(...invalidRows(51)));

      expect(result.invalidRows).toBe(51);
      expect(result.invalidSample).toHaveLength(50);
      // lines 2 to 51: the row on line 52 is counted but not sampled
      expect(result.invalidSample[0]?.line).toBe(2);
      expect(result.invalidSample[49]?.line).toBe(51);
    });

    it("lists the sampled rows in file order", async () => {
      const result = await processText(
        csv("Ana,30", ",25", "Luis", "Eva,-1", "Sara,40", "Pablo,x"),
      );

      expect(result.invalidSample.map((row) => row.line)).toEqual([3, 4, 5, 7]);
    });

    it("gives the line where a multi-line record ends", async () => {
      // the invalid record starts on line 4 and ends on line 5
      const result = await processText(
        csv("Ana,30", "Luis,25", '"Eva\nMaria",-5'),
      );

      expect(result.invalidSample).toEqual([
        { line: 5, reasons: [`age: ${AGE_RANGE}`] },
      ]);
    });

    it("keeps counting valid rows after the sample is full", async () => {
      const result = await processText(
        csv(...invalidRows(51), "Ana,10", "Luis,20"),
      );

      expect(result).toMatchObject({
        totalRows: 53,
        validRows: 2,
        invalidRows: 51,
      });
      expect(metric(result, "Rows analyzed")).toMatchObject({ value: 2 });
      expect(metric(result, "Average age")).toMatchObject({ value: 15 });
    });
  });

  describe("analysis", () => {
    it("analyzes only valid rows, with their transformed values", async () => {
      const result = await processText(
        csv("Ana,20", "Luis,30", "Eva,750", "Sara,40"),
      );

      expect(result.metrics).toEqual([
        { type: "number", label: "Rows analyzed", value: 3 },
        { type: "number", label: "Average age", value: 30 },
      ]);
    });

    it("returns the analyzer metrics with no data for a header-only file", async () => {
      const result = await processText("name,age\n");

      expect(result.metrics).toEqual([
        { type: "number", label: "Rows analyzed", value: 0 },
        { type: "number", label: "Average age", value: null },
      ]);
    });
  });

  describe("edge files", () => {
    it("returns zero counts for a header-only file", async () => {
      const result = await processText("name,age\n");

      expect(result).toMatchObject({
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        invalidSample: [],
      });
    });

    it("samples every row when all of them are invalid", async () => {
      const result = await processText(csv(",30", "Ana,-1", "Luis"));

      expect(result).toMatchObject({
        totalRows: 3,
        validRows: 0,
        invalidRows: 3,
      });
      expect(result.invalidSample).toHaveLength(3);
    });
  });

  describe("failures", () => {
    it("rejects when a quote is never closed", async () => {
      await expect(
        processText(csv("Ana,30", '"Luis,25', "Eva,40")),
      ).rejects.toMatchObject({ code: "CSV_QUOTE_NOT_CLOSED" });
    });

    it("rejects when the source fails in the middle of the file", async () => {
      async function* failing(): AsyncGenerator<Uint8Array> {
        yield Buffer.from("name,age\nAna,30\n");
        throw new Error("disk failure");
      }

      await expect(
        new CsvProcessor(personPreset).process(Readable.from(failing())),
      ).rejects.toThrow("disk failure");
    });

    it("rejects when the analyzer throws on a valid row", async () => {
      // a bug in the preset, not in the file: it must not become an invalid row
      await expect(processText(csv("Ana,30", "boom,40"))).rejects.toThrow(
        "boom",
      );
    });
  });

  describe("state", () => {
    it("does not carry anything from one file to the next", async () => {
      const processor = new CsvProcessor(personPreset);

      const first = await processor.process(source(csv(",30", "Ana,-1")));
      const second = await processor.process(
        source(csv("Ana,10", "Luis,20", "Eva,30", "Sara,40")),
      );

      expect(first).toMatchObject({ totalRows: 2, invalidRows: 2 });
      expect(first.invalidSample).toHaveLength(2);
      expect(second).toMatchObject({
        totalRows: 4,
        validRows: 4,
        invalidRows: 0,
        invalidSample: [],
      });
      expect(metric(second, "Average age")).toMatchObject({ value: 25 });
    });

    it("keeps two files processed at the same time apart", async () => {
      const processor = new CsvProcessor(personPreset);

      const [small, large] = await Promise.all([
        processor.process(slowSource(csv("Ana,10", ",20"))),
        processor.process(
          slowSource(
            csv("Luis,30", "Eva,40", "Sara,50", "Pablo,60", "Rosa,70"),
          ),
        ),
      ]);

      expect(small).toMatchObject({
        totalRows: 2,
        validRows: 1,
        invalidRows: 1,
      });
      expect(small.invalidSample).toEqual([
        { line: 3, reasons: ["name: Required"] },
      ]);
      expect(metric(small, "Average age")).toMatchObject({ value: 10 });

      expect(large).toMatchObject({
        totalRows: 5,
        validRows: 5,
        invalidRows: 0,
        invalidSample: [],
      });
      expect(metric(large, "Average age")).toMatchObject({ value: 50 });
    });
  });

  describe("header", () => {
    const noHeader = {
      missing: ["name", "age"],
      duplicated: [],
      expected: ["name", "age"],
      received: [],
    };

    it("rejects a file without a preset column, naming it", async () => {
      const failure = processText("name\nAna\nLuis\n");

      await expect(failure).rejects.toBeInstanceOf(InvalidCsvHeaderError);
      await expect(failure).rejects.toMatchObject({
        message: 'Invalid header for preset "people". Missing columns: age.',
        details: {
          missing: ["age"],
          duplicated: [],
          expected: ["name", "age"],
          received: ["name"],
        },
      });
    });

    it("rejects a repeated preset column, even when it differs only in case", async () => {
      await expect(
        processText("Name,name,age\nAna,Eva,30\n"),
      ).rejects.toMatchObject({
        code: "INVALID_CSV_HEADER",
        message:
          'Invalid header for preset "people". Duplicated columns: name.',
        details: {
          missing: [],
          duplicated: ["name"],
          expected: ["name", "age"],
          received: ["Name", "name", "age"],
        },
      });
    });

    it("rejects before any row reaches the analyzer", async () => {
      const add = jest.fn();
      const preset: Preset<Person> = {
        ...personPreset,
        createAnalyzer: () => ({ add, finish: () => [] }),
      };
      // every row would be valid: "age" is repeated, and the last copy wins
      const rows = Array.from({ length: 100 }, () => "Ana,30,40");

      await expect(
        new CsvProcessor(preset).process(
          source(["name,age,age", ...rows].join("\n")),
        ),
      ).rejects.toBeInstanceOf(InvalidCsvHeaderError);
      expect(add).not.toHaveBeenCalled();
    });

    it("rejects a file separated by semicolons, showing the column it received", async () => {
      await expect(processText("name;age\nAna;30\n")).rejects.toMatchObject({
        details: {
          missing: ["name", "age"],
          duplicated: [],
          expected: ["name", "age"],
          received: ["name;age"],
        },
      });
    });

    it.each([
      ["an empty file", ""],
      ["a file with only blank lines", "\n\n\n"],
      ["a file with only blank CRLF lines", "\r\n\r\n"],
      ["a file with only a BOM", "\uFEFF"],
    ])("rejects %s as a file with no header row", async (_, text) => {
      const failure = processText(text);

      await expect(failure).rejects.toBeInstanceOf(InvalidCsvHeaderError);
      await expect(failure).rejects.toMatchObject({
        message:
          'The file has no header row. Preset "people" expects the columns: name, age.',
        details: noHeader,
      });
    });

    it("accepts column names with other case and surrounding spaces", async () => {
      const result = await processText(" Name , AGE \nAna,30\n");

      expect(result).toMatchObject({ totalRows: 1, validRows: 1 });
    });

    it("accepts the preset columns in another order", async () => {
      const result = await processText("age,name\n30,Ana\n");

      expect(result).toMatchObject({ totalRows: 1, validRows: 1 });
      expect(metric(result, "Average age")).toMatchObject({ value: 30 });
    });

    it("ignores extra columns, including __proto__", async () => {
      const result = await processText(
        "name,age,__proto__,notes\nAna,30,x,y\n",
      );

      expect(result).toMatchObject({ totalRows: 1, validRows: 1 });
    });

    it("treats a row without the value of an extra column as malformed", async () => {
      const result = await processText("name,age,notes\nAna,30\n");

      expect(result).toMatchObject({ validRows: 0, invalidRows: 1 });
      expect(result.invalidSample).toEqual([
        { line: 2, reasons: ["Expected 3 columns, found 2"] },
      ]);
    });
  });
});
