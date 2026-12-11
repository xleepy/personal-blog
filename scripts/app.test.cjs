/* eslint-disable @typescript-eslint/no-require-imports -- Node test harness. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { loadSource } = require('./load-source.cjs');

test('the generated calendar client requests and displays both year boundaries east and west of UTC', async (t) => {
  const original = process.env.TZ;
  t.after(() => {
    if (original === undefined) {
      delete process.env.TZ;
      return;
    }
    process.env.TZ = original;
  });
  for (const timezone of ['Europe/Prague', 'America/New_York']) {
    process.env.TZ = timezone;
    const signal = new AbortController().signal;
    const calendar = loadSource('src/widgets/holidays/api/calendar.ts', {}, {
      URLSearchParams,
      fetch: async (url, init) => {
        const request = new URL(url);
        assert.equal(request.searchParams.get('countryIsoCode'), 'DE');
        assert.equal(request.searchParams.get('validFrom'), '2026-01-01');
        assert.equal(request.searchParams.get('validTo'), '2026-12-31');
        assert.equal(init.signal, signal);
        return Response.json(['2026-01-01', '2026-12-31'].map((startDate) => ({
          id: startDate, startDate, endDate: startDate, nationwide: true,
          name: [{ language: 'EN', text: 'Holiday' }],
        })));
      },
    });
    const entries = await calendar.loadHolidays('DE', 2026, signal);
    assert.match(entries[0].date, /Jan 1, 2026/);
    assert.match(entries[1].date, /Dec 31, 2026/);
  }
});

test('calendar handles empty translations, HTTP failure and a fresh request after failure', async () => {
  let calls = 0;
  const { loadCountries } = loadSource('src/widgets/holidays/api/calendar.ts', {}, {
    URLSearchParams,
    fetch: async () => {
      calls++;
      if (calls === 1) {
        return new Response(null, { status: 503 });
      }
      return Response.json([{ isoCode: 'CZ', name: [] }]);
    },
  });
  const signal = new AbortController().signal;
  await assert.rejects(loadCountries(signal), /Response returned an error/);
  assert.equal((await loadCountries(signal))[0].label, 'CZ');
});

test('calendar rejects impossible or non-date holiday fields before Date coerces them', async () => {
  let dates;
  const { loadHolidays } = loadSource('src/widgets/holidays/api/calendar.ts', {}, {
    URLSearchParams,
    fetch: async () => Response.json([{ id: 'holiday', name: [], nationwide: true, ...dates }]),
  });
  const signal = new AbortController().signal;
  const validRange = { startDate: '2028-02-29', endDate: '2028-03-01' };

  for (const invalidDate of ['2028-02-31', '2028-02-29T00:00:00Z', Date.UTC(2028, 1, 29)]) {
    dates = { ...validRange, startDate: invalidDate };
    await assert.rejects(loadHolidays('DE', 2028, signal), /Invalid holiday date/);
    dates = { ...validRange, endDate: invalidDate };
    await assert.rejects(loadHolidays('DE', 2028, signal), /Invalid holiday date/);
  }

  dates = validRange;
  const [leapDay] = await loadHolidays('DE', 2028, signal);
  assert.match(leapDay.date, /Feb 29, 2028/);
  assert.equal(leapDay.label, 'Public holiday');
});

test('calendar preserves each holiday scope and rejects missing or non-boolean flags', async () => {
  const holiday = { startDate: '2026-01-01', endDate: '2026-01-01', name: [] };
  let entries = [
    { ...holiday, id: 'national', nationwide: true },
    { ...holiday, id: 'regional', nationwide: false },
  ];
  const { loadHolidays } = loadSource('src/widgets/holidays/api/calendar.ts', {}, {
    URLSearchParams,
    fetch: async () => Response.json(entries),
  });
  const signal = new AbortController().signal;
  const [national, regional] = await loadHolidays('DE', 2026, signal);
  assert.equal(national.nationwide, true);
  assert.equal(regional.nationwide, false);

  for (const nationwide of [undefined, null, 'false', 1]) {
    entries = [{ ...holiday, id: 'invalid', nationwide }];
    await assert.rejects(loadHolidays('DE', 2026, signal), /Invalid holiday scope/);
  }
});

test('calendar rejects malformed or duplicate country codes used by the selector', async () => {
  let countryCodes;
  const { loadCountries } = loadSource('src/widgets/holidays/api/calendar.ts', {}, {
    URLSearchParams,
    fetch: async () => Response.json(countryCodes.map((isoCode) => ({ isoCode, name: [] }))),
  });
  const signal = new AbortController().signal;

  for (const codes of [['CZ', 'CZE'], ['CZ', 'cz'], ['CZ', 'CZ']]) {
    countryCodes = codes;
    await assert.rejects(loadCountries(signal), /Invalid country code/);
  }
});

test('countdown follows the deadline after delayed updates and rounds partial seconds up', () => {
  const { formatTime, remainingTime } = loadSource('src/widgets/pomodoro/model/countdown.ts');
  const deadline = 25 * 60_000;
  assert.equal(formatTime(deadline), '25:00');
  assert.equal(formatTime(remainingTime(deadline, 65_200)), '23:55');
  assert.equal(formatTime(remainingTime(deadline, deadline - 1)), '00:01');
  assert.equal(formatTime(remainingTime(deadline, deadline + 100)), '00:00');
});

test('manual windows fit a narrower desktop, recover their preferred size and resize from a fixed corner', () => {
  const { fitWindow, resizeWindow } = loadSource('src/_pages/desktop/model/windowBounds.ts');
  const wide = { width: 1512, height: 900 };
  const narrow = { width: 390, height: 320 };
  const preferred = { left: 317, top: 90, width: 800, height: 470 };
  assert.deepEqual({ ...fitWindow(preferred, narrow) }, { left: 0, top: 0, ...narrow });
  assert.deepEqual({ ...fitWindow(preferred, wide) }, preferred);
  const minimum = { width: 480, height: 360 };
  const grown = resizeWindow(preferred, { x: 100, y: 20 }, wide, minimum);
  assert.equal(grown.left, preferred.left);
  assert.equal(grown.width, 900);
  const small = resizeWindow(fitWindow(preferred, narrow), { x: -100, y: -100 }, narrow, minimum);
  assert.deepEqual({ ...small }, { left: 0, top: 0, ...narrow });
});
