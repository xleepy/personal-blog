import styles from './PerformanceMonitor.module.css';

type TimingSummary = {
  meanMs: number;
  p95Ms: number;
  sampleCount: number;
};

type Props = {
  summary: {
    frameCount: number;
    frameInterval: TimingSummary | null;
    cpu: TimingSummary | null;
    gpu: TimingSummary | null;
  };
  gpuSupported: boolean;
  isRecording: boolean;
  hasRecording: boolean;
  onRecord: () => void;
  onExport: () => void;
};

const milliseconds = new Intl.NumberFormat('ru', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function MetricRow({ label, timing, unavailable = false }: {
  label: string;
  timing: TimingSummary | null;
  unavailable?: boolean;
}) {
  if (unavailable) {
    return (
      <tr>
        <th scope="row">{label}</th>
        <td colSpan={3}>Недоступно</td>
      </tr>
    );
  }

  const mean = timing ? milliseconds.format(timing.meanMs) : '—';
  const p95 = timing ? milliseconds.format(timing.p95Ms) : '—';

  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{mean}</td>
      <td>{p95}</td>
      <td>{timing?.sampleCount ?? 0}</td>
    </tr>
  );
}

export function PerformanceMonitor({
  summary,
  gpuSupported,
  isRecording,
  hasRecording,
  onRecord,
  onExport,
}: Props) {
  let recordingStatus = hasRecording ? 'Запись готова к экспорту.' : '';
  if (isRecording) {
    recordingStatus = 'Идёт запись…';
  }

  return (
    <>
      <p className={styles.note}>Кадров в выборке: {summary.frameCount}</p>
      <table className={styles.timings} aria-label="Время кадра">
        <thead>
          <tr>
            <th scope="col">Метрика</th>
            <th scope="col">Среднее, мс</th>
            <th scope="col">p95, мс</th>
            <th scope="col">Замеры</th>
          </tr>
        </thead>
        <tbody>
          <MetricRow label="Интервал кадров" timing={summary.frameInterval} />
          <MetricRow label="CPU" timing={summary.cpu} />
          <MetricRow label="GPU" timing={summary.gpu} unavailable={!gpuSupported} />
        </tbody>
      </table>
      <p className={styles.note}>
        CPU — работа сцены в основном потоке. GPU — выполнение команд всего кадра.
        В p95 укладывается 95% замеров.
      </p>
      <div className={styles.actions}>
        <button
          className="win98-button"
          type="button"
          disabled={isRecording}
          onClick={onRecord}
        >
          Записать 10 секунд
        </button>
        <button
          className="win98-button"
          type="button"
          disabled={isRecording || !hasRecording}
          onClick={onExport}
        >
          Экспорт JSON
        </button>
      </div>
      <p className={styles.status} role="status">{recordingStatus}</p>
    </>
  );
}
