import { Configuration, HolidaysApi, RegionalApi, type LocalizedText } from "@/shared/api/holidays";

const config = new Configuration({ basePath: "https://openholidaysapi.org" });
const holidays = new HolidaysApi(config);
const regions = new RegionalApi(config);
const dateLabel = new Intl.DateTimeFormat("en-US", {
  weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});

function nameFor(names: LocalizedText[], fallback: string) {
  const available = names.filter((name) => typeof name?.text === "string" && name.text.trim());
  const english = available.find((name) => name.language === "EN");
  return english?.text ?? available[0]?.text ?? fallback;
}

export async function loadCountries(signal: AbortSignal) {
  const countries = await regions.countriesGet({}, { signal });
  return countries.map(({ isoCode, name }) => {
    if (typeof isoCode !== "string" || !isoCode.trim()) {
      throw new Error("Invalid country code");
    }
    return { isoCode, label: nameFor(name, isoCode) };
  });
}

export async function loadHolidays(countryIsoCode: string, year: number, signal: AbortSignal) {
  // The generated client serializes and parses calendar dates at UTC midnight.
  const entries = await holidays.publicHolidaysGet({
    countryIsoCode,
    validFrom: new Date(Date.UTC(year, 0, 1)),
    validTo: new Date(Date.UTC(year, 11, 31)),
  }, { signal });

  return entries.map(({ id, startDate, endDate, name }) => {
    const overlapsYear = startDate <= endDate && startDate.getUTCFullYear() <= year && endDate.getUTCFullYear() >= year;
    if (typeof id !== "string" || !id || !overlapsYear) {
      throw new Error("Invalid holiday");
    }
    return { id, date: dateLabel.format(startDate), label: nameFor(name, "Public holiday") };
  });
}
