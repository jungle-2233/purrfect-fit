const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const date = /^\d{4}-\d{2}-\d{2}$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const formats = { serviceId: uuid, petId: uuid, startAt: timestamp, checkInDate: date, checkOutDate: date };

export type QuotePrefill = Partial<Record<keyof typeof formats, string>>;

export function readQuotePrefill(params: Record<string, string | string[] | undefined>): QuotePrefill {
  const prefill: QuotePrefill = {};
  for (const key of Object.keys(formats) as (keyof QuotePrefill)[]) {
    const value = params[key];
    if (typeof value === "string" && formats[key].test(value)) prefill[key] = value;
  }
  return prefill;
}

export function isQuoteLinkQuery(query: string) {
  const params = new URLSearchParams(query);
  const values = Object.fromEntries(params);
  if (params.size !== Object.keys(values).length) return false;
  const { service, ...fields } = values;
  return (service === undefined || service === "hotel") &&
    Object.keys(readQuotePrefill(fields)).length === Object.keys(fields).length;
}
