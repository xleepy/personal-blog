"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { loadCountries, loadHolidays } from "../api/calendar";

type Result<T> = { status: "loading" } | { status: "error" } | { status: "ready"; data: T };

function CalendarList<T>({ load, children }: {
  load: (signal: AbortSignal) => Promise<T>;
  children: (data: T) => ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Result<T>>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    load(signal).then((data) => {
      if (!signal.aborted) {
        setResult({ status: "ready", data });
      }
    }).catch(() => {
      if (!signal.aborted) {
        setResult({ status: "error" });
      }
    });
    return () => controller.abort();
  }, [load, attempt]);

  function retry() {
    setResult({ status: "loading" });
    setAttempt((previous) => previous + 1);
  }

  if (result.status === "error") {
    return (
      <div role="alert">
        Could not load the calendar. <button className="win98-taskbar-button" onClick={retry}>Retry</button>
      </div>
    );
  }
  if (result.status === "loading") {
    return <span role="status">Loading...</span>;
  }
  return children(result.data);
}

function CountryHolidays({ country }: { country: string }) {
  const load = useCallback((signal: AbortSignal) => loadHolidays(country, new Date().getFullYear(), signal), [country]);
  return (
    <CalendarList load={load}>
      {(entries) => (
        <ul>
          {entries.map(({ id, date, label }) => <li key={id}>{date} - {label}</li>)}
        </ul>
      )}
    </CalendarList>
  );
}

function CountryCalendar({ countries }: { countries: Awaited<ReturnType<typeof loadCountries>> }) {
  const [selected, setSelected] = useState("DE");
  if (!countries.length) {
    return <p>No countries available.</p>;
  }
  const country = countries.find(({ isoCode }) => isoCode === selected) ?? countries[0];
  return (
    <>
      <select
        aria-label="Country"
        className="win98-select p-2 text-[var(--text-primary)]"
        value={country.isoCode}
        onChange={(event) => setSelected(event.target.value)}
      >
        {countries.map(({ isoCode, label }) => <option key={isoCode} value={isoCode}>{label}</option>)}
      </select>
      <CountryHolidays key={country.isoCode} country={country.isoCode} />
    </>
  );
}

export default function HolidaysApp() {
  return (
    <section className="win98-panel flex min-h-64 flex-col gap-4 p-4">
      <CalendarList load={loadCountries}>
        {(countries) => <CountryCalendar countries={countries} />}
      </CalendarList>
    </section>
  );
}
