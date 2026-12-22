import { inspectionInputErrors } from "@/features/stock/inspectionValidation";

const reading = { numeric: 1, manual_inspection: 0, values: Array(10).fill("") };
it("requires a positive finite sample and a reading for automatic checks", () => {
  for (const sample_size of ["", 0, -1, Infinity, "invalid"]) {
    expect(inspectionInputErrors({ sample_size, readings: [reading] }).sample).toBeTruthy();
  }
  expect(inspectionInputErrors({ sample_size: 1, readings: [reading] }).readings[0]).toBe("Enter at least one reading.");
});
it("accepts zero readings and leaves result calculations to the server", () => {
  expect(inspectionInputErrors({ sample_size: 0.5, readings: [{ ...reading, values: ["0"] }] })).toEqual({ sample: "", readings: [""] });
  expect(inspectionInputErrors({ sample_size: 1, readings: [{ ...reading, values: ["1000"] }] }).readings[0]).toBe("");
});
it("keeps manual readings optional and requires nonnumeric observations", () => {
  expect(inspectionInputErrors({ sample_size: 1, readings: [{ ...reading, manual_inspection: 1 }] }).readings[0]).toBe("");
  expect(inspectionInputErrors({ sample_size: 1, readings: [{ ...reading, numeric: 0, reading_value: " " }] }).readings[0]).toBe("Enter the observed value.");
  expect(inspectionInputErrors({ sample_size: 1, readings: [{ ...reading, numeric: 0, reading_value: "Blue" }] }).readings[0]).toBe("");
});
