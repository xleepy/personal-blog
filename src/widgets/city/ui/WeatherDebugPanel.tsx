'use client';

import { useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { SocialMonitor } from './SocialMonitor';
import { WeatherPerformanceTab } from './WeatherPerformanceTab';
import type { WeatherPerformance } from './canvas/weatherPerformance';
import type { StreetReading } from './canvas/metropolis/StreetActivity';
import type { WeatherData } from '@/entities/weather';
import { WEATHER_VISUALS } from './canvas/constants';
import type { CityView } from './canvas/Metropolis';
import {
  cycleInstant,
  DEFAULT_DEBUG_SETTINGS,
  SOCIAL_DEMO_SEED,
  isNamedTimePreset,
  isWeatherDebugActive,
  type TimePresets,
  type WeatherDebugSettings,
} from './canvas/debug';
import styles from './WeatherDebugPanel.module.css';

type Props = {
  getElapsed: () => number;
  settings: WeatherDebugSettings;
  onChange: (settings: WeatherDebugSettings) => void;
  weather: WeatherData | null;
  reducedMotion: boolean;
  date: string;
  presets: TimePresets;
  instant: Date;
  snowPercent: number;
  displayStreet: Ref<(reading: StreetReading) => void>;
};

const periods = {
  night: 'Ночь',
  sunrise: 'Рассвет',
  morning: 'Утро',
  midday: 'Полдень',
  afternoon: 'День',
  sunset: 'Закат',
  dusk: 'Сумерки',
} as const;

type Measurement = 'cloudCover' | 'precipitation' | 'windSpeed' | 'windDirection';

const measurements: { key: Measurement; label: string; unit: string; max: number; step: number; fallback: number }[] = [
  { key: 'cloudCover', label: 'Облачность', unit: '%', max: 100, step: 1, fallback: 50 },
  { key: 'precipitation', label: 'Осадки', unit: 'мм/ч', max: 10, step: 0.1, fallback: 1 },
  { key: 'windSpeed', label: 'Скорость ветра', unit: 'км/ч', max: 80, step: 1, fallback: 10 },
  { key: 'windDirection', label: 'Направление ветра', unit: '°', max: 360, step: 15, fallback: 180 },
];

const cloudCoverPresets = [
  { value: 0, label: '0% — без облаков' },
  { value: 5, label: '5% — единичные' },
  { value: 20, label: '20% — отдельные' },
  { value: 40, label: '40% — рассеянные' },
  { value: 70, label: '70% — разорванный покров' },
  { value: 100, label: '100% — сплошной' },
];

function manualOverride<T>(automatic: boolean, value: T): T | null {
  return automatic ? null : value;
}

function CityControls({ city, onChange, reducedMotion, seconds }: {
  seconds: number;
  city: CityView;
  onChange: (city: CityView) => void;
  reducedMotion: boolean;
}) {
  const focus = city.target ? 'resident' : city.focus;
  const speed = reducedMotion ? 0 : city.speed;

  return (
    <fieldset className={styles.measurements}>
      <legend>Город</legend>
      <label className={styles.cityZoom}>
        <span>Приближение {city.zoom}×</span>
        <input
          type="range"
          min="1"
          max="6"
          step="0.25"
          value={city.zoom}
          aria-valuetext={`${city.zoom}×`}
          onChange={(event) => onChange({ ...city, zoom: event.target.valueAsNumber })}
        />
      </label>
      <div className={styles.cityOptions}>
        <label className={styles.selectField}>
          Фокус
          <select
            value={focus}
            disabled={city.zoom === 1}
            onChange={(event) => onChange({
              ...city,
              target: undefined,
              focus: event.target.value as CityView['focus'],
            })}
          >
            {city.target && <option value="resident" disabled>Место встречи</option>}
            <option value="stop">Остановка</option>
            <option value="crossing">Переход</option>
            <option value="park">Парк</option>
            <option value="lawn">Поляна</option>
            <option value="stage">Музыка и мяч</option>
            <option value="reading">Чтение</option>
            <option value="chess">Шахматы</option>
            <option value="cafe">Кафе</option>
            <option value="market">Лавка</option>
            <option value="homes">Жилые дома</option>
            <option value="taxi">Такси</option>
            <option value="delivery">Доставка</option>
          </select>
        </label>
        <label className={styles.selectField}>
          Скорость города
          <select
            value={speed}
            disabled={reducedMotion}
            onChange={(event) => onChange({ ...city, speed: Number(event.target.value) })}
          >
            <option value={0}>Пауза</option>
            {[0.5, 1, 2, 4, 8].map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
          </select>
        </label>
      </div>
      <form
        className={styles.measurements}
        onSubmit={(event) => {
          event.preventDefault();

          const seed = Number(new FormData(event.currentTarget).get('seed'));
          onChange({
            ...city,
            target: undefined,
            seed,
            restart: city.restart + 1,
            steps: 0,
          });
        }}
      >
        <label className={styles.cityZoom}>
          Номер города (seed)
          <input
            key={city.restart}
            name="seed"
            type="number"
            min="0"
            max="999999"
            required
            defaultValue={city.seed}
          />
        </label>
        <button type="submit" className="win98-button">Начать заново</button>
      </form>
      <div className={styles.measurementHeader}>
        <output>Город {city.seed} · {seconds} с</output>
        <button
          type="button"
          className="win98-button"
          disabled={speed !== 0}
          onClick={() => onChange({ ...city, steps: city.steps + 1 })}
        >
          Шаг +0,1 с
        </button>
        <button
          type="button"
          className="win98-button"
          disabled={speed !== 0}
          onClick={() => onChange({ ...city, steps: city.steps + 50 })}
        >
          +5 с
        </button>
      </div>
      {reducedMotion && <p className={styles.note}>Город на паузе. В системе включено уменьшение движения.</p>}
      <p className={styles.narrowHint}>Нажми на заголовок, чтобы свернуть панель и увидеть город.</p>
      <button
        type="button"
        className="win98-button"
        onClick={() => onChange({ ...city, zoom: 1, focus: 'stop', target: undefined, speed: 1 })}
      >
        Сбросить вид и скорость
      </button>
    </fieldset>
  );
}

function GroundControls({ settings, onChange, weather, snowPercent }: Pick<Props, 'settings' | 'onChange' | 'weather' | 'snowPercent'>) {
  const temperature = weather?.temperature;
  const sliderTemperature = temperature ?? 0;
  const percent = settings.snowCover === null ? snowPercent : Math.round(settings.snowCover * 100);

  return (
    <fieldset className={styles.measurements}>
      <legend>Температура и снег</legend>
      <div className={styles.measurementHeader}>
        <label htmlFor="debug-temperature">Температура {temperature ?? '—'} °C</label>
        <label>
          <input
            type="checkbox"
            aria-label="Температура автоматически"
            checked={settings.temperature === null}
            disabled={settings.weather === 'unavailable'}
            onChange={(event) => onChange({
              ...settings,
              temperature: manualOverride(event.target.checked, sliderTemperature),
            })}
          /> Авто
        </label>
      </div>
      <input
        id="debug-temperature"
        type="range"
        min="-50"
        max="50"
        step="0.1"
        value={sliderTemperature}
        disabled={settings.weather === 'unavailable'}
        onChange={(event) => onChange({ ...settings, temperature: event.target.valueAsNumber })}
      />
      <div className={styles.measurementHeader}>
        <label htmlFor="debug-snow">Снежный покров {percent}%</label>
        <label>
          <input
            type="checkbox"
            aria-label="Снежный покров автоматически"
            checked={settings.snowCover === null}
            onChange={(event) => onChange({
              ...settings,
              snowCover: manualOverride(event.target.checked, percent / 100),
            })}
          /> Авто
        </label>
      </div>
      <input
        id="debug-snow"
        type="range"
        min="0"
        max="100"
        value={percent}
        onChange={(event) => onChange({ ...settings, snowCover: event.target.valueAsNumber / 100 })}
      />
      <p className={styles.note}>«Авто» продолжает накопление и таяние с текущего уровня в темпе города. На паузе покров сохраняется.</p>
    </fieldset>
  );
}

const debugTabs = [
  { id: 'weather', label: 'Настройки' },
  { id: 'performance', label: 'Performance' },
] as const;

type DebugTab = (typeof debugTabs)[number]['id'];

export default function WeatherDebugPanel({
  profiler,
  settings,
  onChange,
  weather,
  reducedMotion,
  date,
  presets,
  instant,
  snowPercent,
  displayStreet,
  getElapsed,
}: Props & { profiler: WeatherPerformance }) {
  const panelId = useId();
  const tabsRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<DebugTab>('weather');
  const [seconds, setSeconds] = useState(0);

  const { city, cloudCover, cycle, time } = settings;
  const previewWeather = isWeatherDebugActive(settings);
  const previewCity = city.zoom !== 1 || city.speed !== 1;
  const cityPaused = reducedMotion || city.speed === 0;
  const speedLabel = cityPaused ? 'Пауза' : `Скорость ${city.speed}×`;

  const liveDate = time === 'live' && settings.date === null;
  const dateLabel = liveDate ? 'Местная дата прогноза' : 'Дата предпросмотра по UTC';
  const dateFieldLabel = cycle ? 'Дата старта' : 'Дата';
  const timeFieldLabel = cycle ? 'Время старта' : 'Время суток';
  const missingPeriod = isNamedTimePreset(time) && !presets[time];

  const coverPreset = cloudCoverPresets.find(({ value }) => value === cloudCover);
  const selectedCover = cloudCover === null ? 'auto' : coverPreset?.value ?? 'custom';
  const canEditPrecipitation = weather !== null && WEATHER_VISUALS[weather.condition].precipitation !== 'none';

  function handleCityChange(nextCity: CityView) {
    const shouldResetCycleStart = cycle !== null && nextCity.restart !== city.restart;
    if (shouldResetCycleStart) {
      onChange({ ...settings, city: nextCity, cycle: { ...cycle, startSecond: 0 } });
      return;
    }

    onChange({ ...settings, city: nextCity });
  }

  function setCycleMinutes(minutes: number) {
    if (!minutes) {
      onChange({ ...settings, cycle: null });
      return;
    }

    const startSecond = getElapsed();
    const start = cycle ? cycleInstant(cycle, startSecond) : instant;
    onChange({ ...settings, cycle: { minutes, origin: start.getTime(), startSecond } });
  }

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const tabKeys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!tabKeys.includes(event.key)) {
      return;
    }

    event.preventDefault();
    let nextTab: DebugTab = activeTab === 'weather' ? 'performance' : 'weather';
    if (event.key === 'Home') {
      nextTab = 'weather';
    }
    if (event.key === 'End') {
      nextTab = 'performance';
    }

    setActiveTab(nextTab);
    tabsRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${nextTab}"]`)?.focus();
  }

  return (
    <details
      className={`win98-window ${styles.panel}`}
      open={isOpen}
      onToggle={(event) => setIsOpen(event.currentTarget.open)}
    >
      <summary className={styles.title}>
        Город и погода {previewWeather && <span>· Предпросмотр </span>}
        {previewCity && <span>· Зум {city.zoom}× · {speedLabel}</span>}
      </summary>
      <div
        className={styles.tabs}
        role="tablist"
        aria-label="Отладка города"
        ref={tabsRef}
      >
        {debugTabs.map(({ id, label }) => {
          const tabIndex = activeTab === id ? 0 : -1;
          return (
            <button
              key={id}
              className={`win98-button ${styles.tab}`}
              id={`${panelId}-${id}-tab`}
              data-tab={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              aria-controls={`${panelId}-${id}`}
              tabIndex={tabIndex}
              onClick={() => setActiveTab(id)}
              onKeyDown={handleTabKey}
            >
              {label}
            </button>
          );
        })}
      </div>
      <div
        className={styles.content}
        id={`${panelId}-weather`}
        role="tabpanel"
        aria-labelledby={`${panelId}-weather-tab`}
        hidden={activeTab !== 'weather'}
      >
        <CityControls
          city={city}
          reducedMotion={reducedMotion}
          seconds={seconds}
          onChange={handleCityChange}
        />
        <SocialMonitor
          displayStreet={displayStreet}
          onSeconds={setSeconds}
          city={city}
          onChange={(city) => onChange({ ...settings, city })}
          onDemo={() => onChange({
            ...DEFAULT_DEBUG_SETTINGS,
            date: '2026-06-20',
            time: 'midday',
            weather: 'clear',
            temperature: 22,
            weatherReset: settings.weatherReset + 1,
            city: {
              ...DEFAULT_DEBUG_SETTINGS.city,
              seed: SOCIAL_DEMO_SEED,
              focus: 'park',
              zoom: 2.5,
              restart: city.restart + 1,
            },
          })}
        />
        <label className={styles.selectField}>
          Погода
          <select
            value={settings.weather}
            onChange={(event) => onChange({
              ...settings,
              weather: event.target.value as WeatherDebugSettings['weather'],
            })}
          >
            <option value="live">Текущая</option>
            <option value="clear">Ясно</option>
            <option value="partly-cloudy">Переменная облачность</option>
            <option value="overcast">Пасмурно</option>
            <option value="fog">Туман</option>
            <option value="drizzle">Морось</option>
            <option value="rain">Дождь</option>
            <option value="snow">Снег</option>
            <option value="thunderstorm">Гроза</option>
            <option value="unavailable">Недоступна</option>
          </select>
        </label>
        <GroundControls
          settings={settings}
          onChange={onChange}
          weather={weather}
          snowPercent={snowPercent}
        />
        <div className={styles.measurementHeader}>
          <label htmlFor="debug-date">{dateFieldLabel}</label>
          <label>
            <input
              type="checkbox"
              aria-label="Текущая дата"
              checked={settings.date === null}
              onChange={(event) => onChange({
                ...settings,
                date: manualOverride(event.target.checked, date),
              })}
            /> Сегодня
          </label>
        </div>
        <input
          id="debug-date"
          type="date"
          min="0100-01-01"
          max="9999-12-31"
          value={date}
          onChange={(event) => {
            if (event.target.validity.valid) {
              onChange({ ...settings, date: event.target.value || null });
            }
          }}
        />
        <label className={styles.selectField}>
          {timeFieldLabel}
          <select
            value={time}
            onChange={(event) => onChange({
              ...settings,
              time: event.target.value as WeatherDebugSettings['time'],
            })}
          >
            <option value="live">Текущее</option>
            {(Object.keys(periods) as (keyof TimePresets)[]).map((period) => (
              <option
                key={period}
                value={period}
                disabled={!presets[period]}
              >
                {periods[period]}
              </option>
            ))}
            <option value="custom">Своё время</option>
          </select>
        </label>
        {time === 'custom' && (
          <label className={styles.rangeField}>
            <span>Время UTC</span>
            <input
              type="range"
              min="0"
              max="23.75"
              step="0.25"
              value={settings.hour}
              onChange={(event) => onChange({ ...settings, hour: Number(event.target.value) })}
            />
          </label>
        )}
        <label className={styles.selectField}>
          Смена суток
          <select
            value={cycle?.minutes ?? 0}
            onChange={(event) => setCycleMinutes(Number(event.target.value))}
          >
            <option value={0}>По выбранному времени</option>
            {[1, 5, 15, 60].map((minutes) => (
              <option key={minutes} value={minutes}>{minutes} мин за секунду города</option>
            ))}
          </select>
        </label>
        {cycle && <p className={styles.note}>Пауза города останавливает часы. Выбор даты или времени отключает смену суток.</p>}
        <p className={styles.note}>{instant.toISOString().slice(0, 16).replace('T', ' ')} UTC · {dateLabel}</p>
        {missingPeriod && <p className={styles.note}>В этот день выбранного периода нет. Используется текущее время UTC.</p>}
        <fieldset className={styles.measurements} disabled={settings.weather === 'unavailable'}>
          <legend>Параметры погоды</legend>
          <label className={styles.selectField}>
            Тип облаков
            <select
              value={settings.clouds}
              onChange={(event) => onChange({
                ...settings,
                clouds: event.target.value as WeatherDebugSettings['clouds'],
              })}
            >
              <option value="auto">Авто по погоде</option>
              <option value="cumulus">Кучевые</option>
              <option value="stratus">Слоистые — ровный слой (nebulosus)</option>
              <option value="stratus-fractus">Слоистые — рваные (fractus)</option>
              <option value="stratus-undulatus">Слоистые — волнистые (undulatus)</option>
              <option value="stratus-translucidus">Слоистые — просвечивающие</option>
              <option value="stratocumulus">Слоисто-кучевые</option>
              <option value="cirrus">Перистые — тонкие</option>
              <option value="mixed">Смешанные слои</option>
            </select>
          </label>
          <label className={styles.selectField}>
            Покров неба
            <select
              value={selectedCover}
              onChange={(event) => {
                const value = event.target.value;
                onChange({ ...settings, cloudCover: value === 'auto' ? null : Number(value) });
              }}
            >
              <option value="auto">Авто</option>
              {cloudCoverPresets.map(({ value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
              <option value="custom" disabled>Своё значение</option>
            </select>
          </label>
          {measurements.map(({ key, label, unit, max, step, fallback }) => {
            const value = settings[key];
            const precipitationDisabled = key === 'precipitation' && !canEditPrecipitation;
            const isAutomatic = value === null;
            const sliderDisabled = isAutomatic || precipitationDisabled;
            const currentMeasurement = Math.min(max, Math.max(0, weather?.[key] ?? fallback));
            const measurementLabel = isAutomatic ? 'авто' : `${value} ${unit}`;

            return (
              <div className={styles.measurement} key={key}>
                <div className={styles.measurementHeader}>
                  <label htmlFor={`debug-${key}`}>{label}: {measurementLabel}</label>
                  <label>
                    <input
                      type="checkbox"
                      aria-label={`${label}: автоматически`}
                      disabled={precipitationDisabled}
                      checked={isAutomatic}
                      onChange={(event) => onChange({
                        ...settings,
                        [key]: manualOverride(event.target.checked, currentMeasurement),
                      })}
                    /> Авто
                  </label>
                </div>
                <input
                  id={`debug-${key}`}
                  type="range"
                  min="0"
                  max={max}
                  step={step}
                  value={value ?? currentMeasurement}
                  disabled={sliderDisabled}
                  onChange={(event) => onChange({ ...settings, [key]: Number(event.target.value) })}
                />
                {precipitationDisabled && <p className={styles.note}>Выберите морось, дождь, снег или грозу.</p>}
              </div>
            );
          })}
        </fieldset>
        <p className={styles.note}>Панель меняет фон; в трее — текущая погода.</p>
        <button
          className={`win98-button ${styles.reset}`}
          type="button"
          onClick={() => onChange({
            ...DEFAULT_DEBUG_SETTINGS,
            city,
            weatherReset: settings.weatherReset + 1,
          })}
        >
          Вернуть реальную погоду и пересчитать снег
        </button>
      </div>
      <div
        className={styles.content}
        id={`${panelId}-performance`}
        role="tabpanel"
        aria-labelledby={`${panelId}-performance-tab`}
        hidden={activeTab !== 'performance'}
      >
        <WeatherPerformanceTab
          active={isOpen && activeTab === 'performance'}
          profiler={profiler}
        />
      </div>
    </details>
  );
}
