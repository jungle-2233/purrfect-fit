export function toDateString(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function ageOn(birthDate: string, today: string): number {
  const years = Number(today.slice(0, 4)) - Number(birthDate.slice(0, 4));
  return today.slice(5) < birthDate.slice(5) ? years - 1 : years;
}

export function monthsOn(birthDate: string, today: string): number {
  const [birthYear, birthMonth] = birthDate.split("-").map(Number);
  const [year, month] = today.split("-").map(Number);
  const months = (year - birthYear) * 12 + month - birthMonth;
  return today.slice(8) < birthDate.slice(8) ? months - 1 : months;
}

/** "2026-12-24" → "2026.12.24" */
export function toDotDate(date: string): string {
  return date.replaceAll("-", ".");
}
