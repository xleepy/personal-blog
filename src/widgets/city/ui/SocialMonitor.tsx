import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Vector3 } from 'three';
import { SOCIAL_DEMO_SEED } from './canvas/debug';
import type { CityView } from './canvas/Metropolis';
import type { StreetReading } from './canvas/metropolis/StreetActivity';
import { INITIAL_TRAFFIC_SECONDS } from './canvas/metropolis/streetSimulation';
import { participants, partnerOf, type Interaction } from './canvas/metropolis/interactions';
import { pairId, relationship } from './canvas/metropolis/relationships';
import { speaker } from './canvas/metropolis/gestures';
import type { Resident } from './canvas/metropolis/residents';
import { getCarOnSideStreet } from './canvas/metropolis/traffic';
import styles from './WeatherDebugPanel.module.css';

const namesList = new Intl.ListFormat('ru');
const places = { bench: 'на скамейке', street: 'на прогулке', stop: 'на остановке', cafe: 'в кафе', door: 'у подъезда' };
const occupations = {
  office: 'Офисный сотрудник',
  shopkeeper: 'Продавец',
  night: 'Ночная смена',
  student: 'Студент',
  retired: 'Пенсионер',
};
const bonds = { friends: 'друзья', neighbors: 'соседи', acquaintances: 'знакомые', strangers: 'незнакомы' };
const activities = {
  home: 'дома',
  visit: 'в гостях',
  selling: 'работает в лавке',
  marketQueue: 'в очереди за покупками',
  taxiHome: 'возвращается домой из такси',
  away: 'в отъезде',
  out: 'идёт из дома',
  back: 'возвращается домой',
  local: 'по делам',
  park: 'в парке',
  parkReturn: 'возвращается из парка',
  stop: 'идёт на остановку',
  shelter: 'идёт под навес',
  commute: 'идёт на работу пешком',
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

function participantNames(event: Interaction) {
  const names = participants(event).map((id) => '№' + (id + 1));
  return namesList.format(names);
}

function describe(event: Interaction) {
  const action = event.kind === 'wave' ? 'Приветствие' : 'Разговор';
  const summary = event.kind === 'walk' ? 'Совместная прогулка' : `${action} ${places[event.place]}`;
  return `${summary} · ${participantNames(event)}`;
}

function describeActivity({ activity, purpose, routine }: Resident) {
  if (activity.kind === 'visit') {
    const host = '№' + (activity.hostId + 1);
    if (activity.phase === 'return') {
      return activity.bringingFruit ? 'несёт фрукты домой' : 'возвращается из гостей';
    }
    if (activity.phase === 'inside') {
      return 'в гостях у ' + host;
    }
    if (activity.phase === 'welcome' || activity.phase === 'enter') {
      return 'у подъезда с ' + host;
    }
    const action = activity.bringingFruit ? 'несёт фрукты' : 'идёт в гости к';
    return action + ' ' + host;
  }
  if (activity.kind === 'home' && activity.guestId !== undefined) {
    if (activity.welcoming) {
      return 'встречает у подъезда №' + (activity.guestId + 1);
    }
    const action = activity.receiving ? 'принимает гостя' : 'ждёт гостя';
    return action + ' №' + (activity.guestId + 1);
  }
  if (activity.kind === 'local' && activity.place === 'market' && activity.waitingSince !== undefined) {
    return activity.restUntil === null ? 'возвращается без покупок' : 'ждёт поставку фруктов';
  }
  if (activity.kind === 'home' && activity.asleep) {
    return 'спит';
  }
  if (activity.kind === 'selling' && activity.leaving) {
    return 'закрыл лавку, идёт домой';
  }
  if (activity.kind === 'local' && activity.shoppingBag) {
    return 'несёт покупки домой';
  }
  if (activity.kind === 'local' && purpose === 'work') {
    return 'обеденный перерыв';
  }
  if (activity.kind === 'home' && activity.waitForCafeUntil !== undefined) {
    return 'ждёт свободный столик';
  }
  if (activity.kind === 'shelter' && activity.leaving) {
    return 'идёт из-под навеса в очередь';
  }
  if (activity.kind === 'stop' && activity.hurrying) {
    return 'спешит к автобусу';
  }
  if (activity.kind === 'stop' && activity.joinedAt !== null) {
    return 'ждёт автобус';
  }
  if (activity.kind === 'park' && activity.restUntil !== null) {
    return 'сидит на скамейке';
  }
  if (activity.kind === 'local' && activity.restUntil !== null) {
    return activity.place === 'cafe' ? 'сидит за столиком' : 'у магазина';
  }
  const student = routine.occupation === 'student';
  if (activity.kind === 'commute' && student) {
    return 'идёт на занятия пешком';
  }
  if (activity.kind === 'out' && purpose === 'work') {
    return student ? 'вышел на занятия' : 'вышел на работу';
  }
  if (activity.kind === 'away' && purpose === 'work') {
    return student ? 'на занятиях' : 'на работе';
  }
  return activities[activity.kind];
}

function streetSummary(frame: StreetReading['frame']) {
  const routes = frame.sidewalkWalkers.length + frame.parkWalkers.length + frame.sideStreetWalkers.length;
  const vehicles = frame.traffic.reduce((count, lane) =>
    count + lane.vehicles.length + Number(!!getCarOnSideStreet(lane)), 0);
  const events = [`Транспорт ${vehicles}`, `Фоновые маршруты ${routes}`];
  if (frame.market.opening > 0) {
    events.push(`Лавка · лотков с фруктами ${Math.floor(frame.market.display)}`);
  }
  for (const person of frame.parkLife.people) {
    const roles = { pet: 'Встреча с собакой', leaves: 'Сбор листьев', build: 'Лепят снеговика', clear: 'Уборка снега' };
    events.push(roles[person.role]);
  }
  if (frame.parkLife.flock) {
    events.push('Голуби');
  }
  const { garden, time } = frame.parkLife;
  if (garden?.reading && time >= garden.reading.start && time < garden.reading.end) {
    events.push('Чтение в саду');
  }
  if (garden?.chess && time >= garden.chess.start && time < garden.chess.end) {
    events.push('Партия в шахматы');
  }
  if (garden?.show && time >= garden.show.start && time < garden.show.end) {
    events.push(garden.show.kind === 'music' ? 'Уличный музыкант' : 'Игра в мяч');
  }
  for (const visit of frame.parkVisitors) {
    events.push(visit.kind === 'run' ? 'Пробежка' : 'Прогулка с собакой');
  }
  for (const { vehicles, turning } of frame.traffic) {
    if (turning?.delivery?.phase === 'unloading') {
      events.push('Курьер с доставкой');
    }
    for (const vehicle of vehicles) {
      if (vehicle.kind === 'car' && vehicle.taxi?.phase === 'stopped') {
        events.push(vehicle.taxi.fare === 'pickup' ? 'Посадка в такси' : 'Выход из такси');
      }
    }
  }
  return events.join(' · ');
}

function markerAction(event: Interaction, time: number) {
  if (event.kind === 'walk') {
    return 'идут вместе';
  }
  return event.kind === 'wave' ? 'приветствие' : 'говорит №' + (speaker(event, time) + 1);
}

function eventKey(event: Interaction) {
  return `${event.start}-${event.first}-${event.second}`;
}

function closeUp(snapshot: Snapshot, city: CityView, ids: readonly number[]): CityView | undefined {
  const target = new Vector3();
  for (const id of ids) {
    const position = snapshot.positions.get(id);
    if (!position) {
      return;
    }
    target.x += position.x;
    target.y += position.y;
    target.z += position.z;
  }
  target.divideScalar(ids.length);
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
        const third = event?.third === undefined ? undefined : positions.get(event.third);
        const right = other?.left ?? left;
        const x = third ? (left + right + third.left) / 3 : (left + right) / 2;
        const y = Math.min(top, other?.top ?? top, third?.top ?? top);
        let label = '№' + (id + 1);
        if (event) {
          const action = markerAction(event, frame.trafficSeconds);
          label = `${participantNames(event)} · ${action}`;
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
      const kind = item.kind === 'talk' ? item.place : item.kind;
      if (kind !== selector.value) {
        return false;
      }

      const eventAge = snapshot.frame.trafficSeconds - item.start;
      const settleTime = item.kind === 'walk' ? 1.6 : 0.35;
      return eventAge >= settleTime;
    });
    if (!event) {
      return;
    }
    const view = closeUp(snapshot, city, participants(event));
    if (view) {
      selector.value = '';
      onChange(view);
    }
  }, [snapshot, city, onChange]);

  if (!snapshot) {
    return <p className={styles.note}>Ожидаем первый кадр города…</p>;
  }

  const { frame, positions } = snapshot;
  const { active, recent, memory } = frame.social;
  const person = frame.residents[selected];
  const { routine } = person;
  const outing = frame.social.outings.find(({ first, second }) => first === selected || second === selected);
  const later = frame.social.postponedOutings.find(({ first, second }) => first === selected || second === selected);
  const meeting = active.find((event) => partnerOf(event, selected) !== undefined);
  const seatedUnderRoof = person.activity.kind === 'shelter'
    && frame.walkingResidents.some((walker) => walker.id === selected && walker.pose.sit === 1);
  const activity = seatedUnderRoof ? 'ждёт под навесом' : describeActivity(person);
  const status = meeting ? describe(meeting) : activity;
  const contacts = frame.residents.flatMap(({ id }) => {
    const bond = relationship(frame.seed, selected, id, memory);
    if (id === selected || bond === 'strangers') {
      return [];
    }
    const count = memory[pairId(selected, id)]?.encounters;
    const meetings = count ? ` (встреч — ${count})` : '';
    return [`№${id + 1} — ${bonds[bond]}${meetings}`];
  });
  const sociability = Math.round(routine.sociability * 100);
  const friendliness = Math.round(routine.friendliness * 100);
  const patience = Math.round(routine.patience * 100);
  const { hunger, fatigue, company, discomfort } = person.needs;
  const usualStop = person.usualStop === 'cafe' ? 'кафе' : 'фруктовая лавка';

  function inspect(ids: readonly number[]) {
    if (!snapshot) {
      return;
    }
    const view = closeUp(snapshot, city, ids);
    if (view) {
      setSelected(ids[0]);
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
        <p className={styles.note}>Перезапустит город №{SOCIAL_DEMO_SEED} в ясный выходной. «Рассмотреть» приближает место и ставит город на паузу.</p>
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
            <option value="cafe">Разговор в кафе</option>
            <option value="door">Встреча у подъезда</option>
            <option value="walk">Совместная прогулка</option>
            <option value="street">Разговор на прогулке</option>
            <option value="wave">Приветствие</option>
          </select>
        </label>
        {markers && <Markers snapshot={snapshot} selected={selected} />}
        <strong>Сейчас</strong>
        <span>{streetSummary(frame)}</span>
        {!active.length && <span>Пока никто не общается.</span>}
        {active.map((event) => (
          <div key={eventKey(event)} className={styles.encounter}>
            <span>
              {describe(event)}
              {event.third === undefined && ' · ' + bonds[relationship(frame.seed, event.first, event.second, memory)]}
            </span>
            <button
              type="button"
              className="win98-button"
              onClick={() => inspect(participants(event))}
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
        <span>№{selected + 1} · {occupations[routine.occupation]} · {status}</span>
        {outing && <span>Прогулка №{outing.first + 1} и №{outing.second + 1} · скамейка №{outing.bench + 1}</span>}
        {later && <span>Отложенная прогулка №{later.first + 1} и №{later.second + 1}</span>}
        <span>Общительность {sociability}% · Дружелюбие {friendliness}% · Терпение {patience}%</span>
        <span>Голод {Math.round(hunger * 100)}% · Усталость {Math.round(fatigue * 100)}%</span>
        <span>Потребность в общении {Math.round(company * 100)}% · Дискомфорт {Math.round(discomfort * 100)}%</span>
        {person.usualStop && <span>Привычное место · {usualStop}</span>}
        <span>{contacts.join(', ')}</span>
        <button
          type="button"
          className="win98-button"
          disabled={!positions.has(selected)}
          onClick={() => inspect([selected])}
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
