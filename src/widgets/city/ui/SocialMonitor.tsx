import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Vector3 } from 'three';
import type { CityView } from './canvas/Metropolis';
import type { StreetReading } from './canvas/metropolis/StreetActivity';
import { INITIAL_TRAFFIC_SECONDS } from './canvas/metropolis/streetSimulation';
import { partnerOf, type Interaction } from './canvas/metropolis/interactions';
import { relationship } from './canvas/metropolis/relationships';
import { speaker } from './canvas/metropolis/gestures';
import type { Resident } from './canvas/metropolis/residents';
import styles from './WeatherDebugPanel.module.css';

const places = { bench: 'на скамейке', street: 'на прогулке', stop: 'на остановке' };
const bonds = { friends: 'друзья', neighbors: 'соседи', acquaintances: 'знакомые', strangers: 'незнакомы' };
const activities = {
  home: 'дома',
  away: 'в отъезде',
  out: 'идёт из дома',
  back: 'возвращается домой',
  local: 'по делам',
  park: 'в парке',
  stop: 'идёт на остановку',
  leaving: 'уходит из очереди',
  returning: 'идёт от автобуса',
  boarding: 'садится в автобус',
  alighting: 'выходит из автобуса',
};

function observeStreet({ seconds, frame, mesh, camera }: StreetReading) {
  const positions = new Map<number, { x: number; y: number; z: number; left: number; top: number }>();

  camera.updateMatrixWorld();
  mesh.updateWorldMatrix(true, false);

  for (const { id, pose } of frame.walkingResidents) {
    const point = new Vector3(pose.x, pose.height + 0.56, pose.z)
      .applyMatrix4(mesh.matrixWorld)
      .project(camera);
    positions.set(id, {
      x: pose.x,
      y: pose.height + 0.3,
      z: pose.z,
      left: (1 + point.x) * 50,
      top: (1 - point.y) * 50,
    });
  }

  return { seconds, frame, positions };
}

type Snapshot = ReturnType<typeof observeStreet>;

function showsSameSummary(previous: StreetReading | null, next: StreetReading) {
  if (!previous || previous.seconds !== next.seconds) {
    return false;
  }

  const previousSocial = previous.frame.social;
  const nextSocial = next.frame.social;
  const sameRecentEncounters = previousSocial.recent === nextSocial.recent;
  return sameRecentEncounters && previousSocial.active.length === nextSocial.active.length;
}

function describe(event: Interaction) {
  const action = event.kind === 'wave' ? 'Приветствие' : 'Разговор';
  return `${action} ${places[event.place]} · №${event.first + 1} и №${event.second + 1}`;
}

function describeActivity({ activity, purpose }: Resident) {
  if (activity.kind === 'stop' && activity.joinedAt !== null) {
    return 'ждёт автобус';
  }
  if (activity.kind === 'park' && activity.restUntil !== null) {
    return 'сидит на скамейке';
  }
  if (activity.kind === 'local' && activity.restUntil !== null) {
    return activity.place === 'cafe' ? 'сидит за столиком' : 'у магазина';
  }
  if (activity.kind === 'out' && purpose === 'work') {
    return 'вышел на работу';
  }
  return activities[activity.kind];
}

function eventKey(event: Interaction) {
  return `${event.start}-${event.first}-${event.second}`;
}

function closeUp(snapshot: Snapshot, city: CityView, id: number, other = id): CityView | undefined {
  const a = snapshot.positions.get(id);
  const b = snapshot.positions.get(other);
  if (!a || !b) {
    return;
  }
  const target = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  return { ...city, target, speed: 0, zoom: 4 };
}

function Markers({ snapshot, selected }: { snapshot: Snapshot; selected: number }) {
  const { frame, positions } = snapshot;
  return createPortal(
    <div aria-hidden="true" className={styles.markers}>
      {Array.from(positions, ([id, { left, top }]) => {
        const event = frame.social.active.find((item) => partnerOf(item, id) !== undefined);
        const showMarker = event ? id === event.first : id === selected;
        if (!showMarker) {
          return null;
        }
        const other = event && positions.get(event.second);
        const x = other ? (left + other.left) / 2 : left;
        const y = other ? Math.min(top, other.top) : top;
        let label = '№' + (id + 1);
        if (event) {
          const action = event.kind === 'wave' ? 'приветствие' : 'говорит №' + (speaker(event, frame.trafficSeconds) + 1);
          label += ' и №' + (event.second + 1) + ' · ' + action;
        }
        return (
          <span key={id} style={{ left: x + '%', top: y + '%' }}>{label}</span>
        );
      })}
    </div>,
    document.body,
  );
}

export function SocialMonitor({ displayStreet, onSeconds, city, onChange, onDemo }: {
  displayStreet: Ref<(reading: StreetReading) => void>;
  onSeconds: (seconds: number) => void;
  city: CityView;
  onChange: (city: CityView) => void;
  onDemo: () => void;
}) {
  const pauseAt = useRef<HTMLSelectElement>(null);
  const panel = useRef<HTMLDetailsElement>(null);
  const lastReading = useRef<StreetReading | null>(null);

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [selected, setSelected] = useState(0);
  const [markers, setMarkers] = useState(false);

  useImperativeHandle(displayStreet, () => (reading) => {
    const previous = lastReading.current;
    lastReading.current = reading;
    onSeconds(reading.seconds);

    const overlayHidden = !panel.current?.open && !markers;
    if (overlayHidden && showsSameSummary(previous, reading)) {
      return;
    }
    setSnapshot(observeStreet(reading));
  }, [markers, onSeconds]);

  useEffect(() => {
    const selector = pauseAt.current;
    if (!snapshot || !selector?.value || !city.speed) {
      return;
    }

    // Allow the participants to turn before freezing the scene.
    const event = snapshot.frame.social.active.find((item) => {
      const kind = item.kind === 'wave' ? 'wave' : item.place;
      if (kind !== selector.value) {
        return false;
      }

      const eventAge = snapshot.frame.trafficSeconds - item.start;
      return eventAge >= 0.35;
    });
    if (!event) {
      return;
    }
    const view = closeUp(snapshot, city, event.first, event.second);
    if (view) {
      selector.value = '';
      onChange(view);
    }
  }, [snapshot, city, onChange]);

  if (!snapshot) {
    return <p className={styles.note}>Ожидаем первый кадр города…</p>;
  }

  const { frame, positions } = snapshot;
  const { active, recent } = frame.social;
  const person = frame.residents[selected];
  const { routine } = person;
  const meeting = active.find((event) => partnerOf(event, selected) !== undefined);
  const status = meeting ? describe(meeting) : describeActivity(person);
  const contacts = frame.residents.filter(
    ({ id }) => id !== selected && relationship(frame.seed, selected, id) !== 'strangers',
  );
  const sociability = Math.round(routine.sociability * 100);
  const friendliness = Math.round(routine.friendliness * 100);
  const patience = Math.round(routine.patience * 100);

  function inspect(id: number, other = id) {
    if (!snapshot) {
      return;
    }
    const view = closeUp(snapshot, city, id, other);
    if (view) {
      setSelected(id);
      setMarkers(true);
      onChange(view);
    }
  }

  return (
    <details
      ref={panel}
      className={styles.social}
      onToggle={() => {
        if (panel.current?.open && lastReading.current) {
          setSnapshot(observeStreet(lastReading.current));
        }
      }}
    >
      <summary>Общение жителей · сейчас {active.length}</summary>
      <div className={styles.measurements}>
        <button
          type="button"
          className="win98-button"
          onClick={() => {
            setMarkers(true);
            onDemo();
          }}
        >
          Запустить пример встреч
        </button>
        <p className={styles.note}>Перезапустит город №42 в ясный выходной. «Рассмотреть» приближает место и ставит город на паузу.</p>
        <label>
          <input
            type="checkbox"
            checked={markers}
            onChange={(event) => setMarkers(event.target.checked)}
          /> Метки над жителями
        </label>
        <label className={styles.selectField}>
          Приблизить и поставить на паузу один раз
          <select
            ref={pauseAt}
            defaultValue=""
            onChange={(event) => {
              if (event.target.value) {
                setMarkers(true);
              }
            }}
          >
            <option value="">Выключено</option>
            <option value="stop">Разговор на остановке</option>
            <option value="bench">Разговор на скамейке</option>
            <option value="street">Разговор на прогулке</option>
            <option value="wave">Приветствие</option>
          </select>
        </label>
        {markers && <Markers snapshot={snapshot} selected={selected} />}
        <strong>Сейчас</strong>
        {!active.length && <span>Пока никто не общается.</span>}
        {active.map((event) => (
          <div key={eventKey(event)} className={styles.encounter}>
            <span>{describe(event)} · {bonds[relationship(frame.seed, event.first, event.second)]}</span>
            <button
              type="button"
              className="win98-button"
              onClick={() => inspect(event.first, event.second)}
            >
              Рассмотреть
            </button>
          </div>
        ))}
        <label className={styles.selectField}>
          Житель
          <select value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
            {frame.residents.map(({ id }) => <option key={id} value={id}>№{id + 1}</option>)}
          </select>
        </label>
        <span>№{selected + 1} · {status}</span>
        <span>Общительность {sociability}% · Дружелюбие {friendliness}% · Терпение {patience}%</span>
        <span>{contacts.map(({ id }) => '№' + (id + 1) + ' — ' + bonds[relationship(frame.seed, selected, id)]).join(', ')}</span>
        <button
          type="button"
          className="win98-button"
          disabled={!positions.has(selected)}
          onClick={() => inspect(selected)}
        >
          Показать жителя
        </button>
        <strong>Последние встречи</strong>
        {!recent.length && <span>Встреч ещё не было.</span>}
        {recent.map((event) => (
          <span key={eventKey(event)}>{event.start - INITIAL_TRAFFIC_SECONDS} с · {describe(event)}</span>
        ))}
      </div>
    </details>
  );
}
