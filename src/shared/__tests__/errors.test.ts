import {
  AppError,
  BadRequestError,
  InvalidCsvHeaderError,
  NotFoundError,
} from "../errors";

describe("AppError", () => {
  it("is an Error that carries a status code, a stable code and a message", () => {
    const error = new AppError(500, "INTERNAL_ERROR", "Something went wrong");

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(500);
    expect(error.code).toBe("INTERNAL_ERROR");
    expect(error.message).toBe("Something went wrong");
  });

  it("leaves details undefined when they are not given", () => {
    const error = new AppError(500, "INTERNAL_ERROR", "Something went wrong");

    expect(error.details).toBeUndefined();
  });

  it("keeps the details it receives", () => {
    const details = { field: "preset", reason: "unknown" };
    const error = new AppError(400, "BAD_REQUEST", "Invalid preset", details);

    expect(error.details).toEqual(details);
  });

  it("uses the class name as its name and keeps a stack trace", () => {
    const error = new AppError(500, "INTERNAL_ERROR", "Boom");

    expect(error.name).toBe("AppError");
    expect(error.stack).toContain("Boom");
  });
});

describe("NotFoundError", () => {
  it("is an AppError with status 404 and code NOT_FOUND", () => {
    const error = new NotFoundError();

    expect(error).toBeInstanceOf(AppError);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.statusCode).toBe(404);
    expect(error.code).toBe("NOT_FOUND");
    expect(error.name).toBe("NotFoundError");
  });

  it("has a default message that can be replaced", () => {
    expect(new NotFoundError().message).toBe("Resource not found");
    expect(new NotFoundError("Job not found").message).toBe("Job not found");
  });
});

describe("BadRequestError", () => {
  it("is an AppError with status 400 and code BAD_REQUEST", () => {
    const error = new BadRequestError("Malformed JSON body");

    expect(error).toBeInstanceOf(AppError);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toBe("Malformed JSON body");
    expect(error.name).toBe("BadRequestError");
  });

  it("passes its details through", () => {
    const error = new BadRequestError("Invalid body", { line: 1 });

    expect(error.details).toEqual({ line: 1 });
  });
});

describe("InvalidCsvHeaderError", () => {
  const valid = {
    missing: [],
    duplicated: [],
    expected: ["name", "age", "city"],
    received: ["name", "age", "city"],
  };

  it("is an AppError with status 400 and code INVALID_CSV_HEADER", () => {
    const error = new InvalidCsvHeaderError("people", {
      ...valid,
      missing: ["city"],
      received: ["name", "age"],
    });

    expect(error).toBeInstanceOf(AppError);
    expect(error).toBeInstanceOf(InvalidCsvHeaderError);
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe("INVALID_CSV_HEADER");
    expect(error.name).toBe("InvalidCsvHeaderError");
  });

  it("keeps the details it is built from", () => {
    const details = {
      missing: ["city"],
      duplicated: ["name"],
      expected: ["name", "age", "city"],
      received: ["Name", "name", "age"],
    };

    expect(new InvalidCsvHeaderError("people", details).details).toEqual(
      details,
    );
  });

  it("names the preset and every missing column", () => {
    const error = new InvalidCsvHeaderError("people", {
      ...valid,
      missing: ["age", "city"],
      received: ["name"],
    });

    expect(error.message).toBe(
      'Invalid header for preset "people". Missing columns: age, city.',
    );
  });

  it("names every duplicated column", () => {
    const error = new InvalidCsvHeaderError("people", {
      ...valid,
      duplicated: ["name", "age"],
      received: ["name", "age", "city", "name", "age"],
    });

    expect(error.message).toBe(
      'Invalid header for preset "people". Duplicated columns: name, age.',
    );
  });

  it("names missing and duplicated columns together", () => {
    const error = new InvalidCsvHeaderError("people", {
      ...valid,
      missing: ["city"],
      duplicated: ["name"],
      received: ["name", "name", "age"],
    });

    expect(error.message).toBe(
      'Invalid header for preset "people". Missing columns: city. Duplicated columns: name.',
    );
  });

  it("says the file has no header row when no column was received", () => {
    const error = new InvalidCsvHeaderError("people", {
      ...valid,
      missing: ["name", "age", "city"],
      received: [],
    });

    expect(error.message).toBe(
      'The file has no header row. Preset "people" expects the columns: name, age, city.',
    );
  });
});
