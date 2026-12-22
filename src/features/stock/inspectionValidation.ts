type InspectionInput = {
  sample_size: number | string;
  readings: { numeric: number | boolean; manual_inspection?: number | boolean; values: string[]; reading_value?: string }[];
};

/** Mirrors existing inspection_service input requirements, not acceptance calculations. */
export function inspectionInputErrors(inspection: InspectionInput) {
  const sample = Number(inspection.sample_size);
  return {
    sample: !Number.isFinite(sample) || sample <= 0 ? "Enter a sample size greater than zero." : "",
    readings: inspection.readings.map(row => row.manual_inspection ? "" : row.numeric
      ? row.values.some(value => String(value ?? "").trim()) ? "" : "Enter at least one reading."
      : row.reading_value?.trim() ? "" : "Enter the observed value."),
  };
}
