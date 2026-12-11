import { Configuration, HolidaysApi, RegionalApi, type LocalizedText } from "@/shared/api/holidays";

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

function localizedName(names: LocalizedText[], fallback: string) {
  const availableNames = names.filter((name) => typeof name?.text === "string" && name.text.trim());
  const englishName = availableNames.find((name) => name.language === "EN");

  return englishName?.text ?? availableNames[0]?.text ?? fallback;
}

export async function loadCountries(signal: AbortSignal) {
  const countries = await regions.countriesGet({}, { signal });

  return countries.map(({ isoCode, name }) => {
    if (typeof isoCode !== "string" || !isoCode.trim()) {
      throw new Error("Invalid country code");
    }

    return { isoCode, label: localizedName(name, isoCode) };
  });
}

export async function loadHolidays(countryIsoCode: string, year: number, signal: AbortSignal) {
  // The generated client serializes and parses calendar dates at UTC midnight.
  const validFrom = new Date(Date.UTC(year, 0, 1));
  const validTo = new Date(Date.UTC(year, 11, 31));
  const entries = await holidays.publicHolidaysGet({ countryIsoCode, validFrom, validTo }, { signal });

  return entries.map(({ id, startDate, endDate, name }) => {
    const datesAreOrdered = startDate <= endDate;
    const overlapsRequestedYear = datesAreOrdered
      && startDate.getUTCFullYear() <= year
      && endDate.getUTCFullYear() >= year;
    const hasIdentifier = typeof id === "string" && id.length > 0;

    if (!hasIdentifier || !overlapsRequestedYear) {
      throw new Error("Invalid holiday");
    }

    return {
      id,
      date: dateFormatter.format(startDate),
      label: localizedName(name, "Public holiday"),
    };
  });
}
