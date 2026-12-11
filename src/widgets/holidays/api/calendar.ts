import { Configuration, HolidaysApi, RegionalApi } from "@/shared/api/holidays";
import { isRecord } from "@/shared/lib/is-record";

const config = new Configuration({ basePath: "https://openholidaysapi.org" });
const holidays = new HolidaysApi(config);
const regions = new RegionalApi(config);

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function readCalendarList(value: unknown): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error("Invalid calendar list");
  }

  return value;
}

function localizedName(names: unknown, fallback: string) {
  const availableNames = readCalendarList(names).flatMap((name) => {
    if (!isRecord(name) || typeof name.text !== "string" || !name.text.trim()) {
      return [];
    }

    return [{ language: name.language, text: name.text }];
  });
  const englishName = availableNames.find((name) => name.language === "EN");

  return englishName?.text ?? availableNames[0]?.text ?? fallback;
}

function readCalendarDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error("Invalid holiday date");
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new Error("Invalid holiday date");
  }

  return date;
}

export async function loadCountries(signal: AbortSignal) {
  const response = await regions.countriesGetRaw({}, { signal });
  const countries = readCalendarList(await response.raw.json());
  const countryCodes = new Set<string>();

  return countries.map((country) => {
    if (!isRecord(country)) {
      throw new Error("Invalid country");
    }

    const { isoCode, name } = country;
    const hasCountryCode = typeof isoCode === "string" && isoCode.length === 2 && /[A-Z]{2}/.test(isoCode);
    if (!hasCountryCode || countryCodes.has(isoCode)) {
      throw new Error("Invalid country code");
    }

    countryCodes.add(isoCode);
    return { isoCode, label: localizedName(name, isoCode) };
  });
}

export async function loadHolidays(countryIsoCode: string, year: number, signal: AbortSignal) {
  // Keep the generated request serialization and check the response's date strings before Date can normalize them.
  const validFrom = new Date(Date.UTC(year, 0, 1));
  const validTo = new Date(Date.UTC(year, 11, 31));
  const response = await holidays.publicHolidaysGetRaw({ countryIsoCode, validFrom, validTo }, { signal });
  const entries = readCalendarList(await response.raw.json());

  return entries.map((entry) => {
    if (!isRecord(entry) || typeof entry.id !== "string" || !entry.id) {
      throw new Error("Invalid holiday");
    }

    if (typeof entry.nationwide !== "boolean") {
      throw new Error("Invalid holiday scope");
    }

    const startDate = readCalendarDate(entry.startDate);
    const endDate = readCalendarDate(entry.endDate);
    const datesAreOrdered = startDate <= endDate;
    const overlapsRequestedYear = datesAreOrdered
      && startDate.getUTCFullYear() <= year
      && endDate.getUTCFullYear() >= year;

    if (!overlapsRequestedYear) {
      throw new Error("Invalid holiday");
    }

    return {
      id: entry.id,
      date: dateFormatter.format(startDate),
      label: localizedName(entry.name, "Public holiday"),
      nationwide: entry.nationwide,
    };
  });
}
