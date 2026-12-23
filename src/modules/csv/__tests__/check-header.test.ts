import { checkHeader } from "../check-header";

// checkHeader receives header names already normalized by parseCsv
describe("checkHeader", () => {
  const preset = ["name", "age", "city"];

  it("finds no problems when the header has exactly the preset columns", () => {
    expect(checkHeader(["name", "age", "city"], preset)).toEqual({
      missing: [],
      duplicated: [],
    });
  });

  it("does not care about the order of the columns", () => {
    expect(checkHeader(["city", "name", "age"], preset)).toEqual({
      missing: [],
      duplicated: [],
    });
  });

  it("reports a missing preset column", () => {
    expect(checkHeader(["name", "age"], preset)).toEqual({
      missing: ["city"],
      duplicated: [],
    });
  });

  it("reports every missing column in preset order", () => {
    expect(checkHeader(["age"], preset)).toEqual({
      missing: ["name", "city"],
      duplicated: [],
    });
  });

  it("reports every preset column as missing for an empty header", () => {
    expect(checkHeader([], preset)).toEqual({
      missing: ["name", "age", "city"],
      duplicated: [],
    });
  });

  it("reports a repeated preset column", () => {
    expect(checkHeader(["name", "age", "city", "name"], preset)).toEqual({
      missing: [],
      duplicated: ["name"],
    });
  });

  it("reports a column repeated three times only once", () => {
    expect(
      checkHeader(["name", "name", "age", "name", "city"], preset),
    ).toEqual({ missing: [], duplicated: ["name"] });
  });

  it("reports repeated columns in preset order", () => {
    expect(checkHeader(["city", "age", "city", "name", "age"], preset)).toEqual(
      { missing: [], duplicated: ["age", "city"] },
    );
  });

  it("reports missing and repeated columns together", () => {
    expect(checkHeader(["name", "name", "age"], preset)).toEqual({
      missing: ["city"],
      duplicated: ["name"],
    });
  });

  it("ignores extra columns, even when they are repeated", () => {
    expect(
      checkHeader(["name", "age", "city", "notes", "notes"], preset),
    ).toEqual({ missing: [], duplicated: [] });
  });

  it("ignores extra columns with unusual names", () => {
    expect(
      checkHeader(["name", "age", "city", "__proto__", ""], preset),
    ).toEqual({ missing: [], duplicated: [] });
  });
});
