import styles from './PerformanceMonitor.module.css';

type TimingSummary = {
  meanMs: number;
  p95Ms: number;
  sampleCount: number;
};

type CountSummary = {
  mean: number;
  p95: number;
  sampleCount: number;
};

const recordingMessages = {
  idle: '',
  recording: 'Идёт запись…',
  empty: 'За 10 секунд не отрисовано ни одного кадра.',
  ready: 'Запись готова к экспорту.',
};

type Props = {
  summary: {
    frameCount: number;
    frameInterval: TimingSummary | null;
    cpu: TimingSummary | null;
    gpu: TimingSummary | null;
    drawCalls: CountSummary | null;
    triangles: CountSummary | null;
  };
  gpuSupported: boolean;
  captureStatus: keyof typeof recordingMessages;
  hasRecording: boolean;
  onRecord: () => void;
  onExport: () => void;
};

const milliseconds = new Intl.NumberFormat('ru', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const counts = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });

function MetricRow({ label, summary, unavailable = false }: {
  label: string;
  summary: TimingSummary | CountSummary | null;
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

  let mean = '—';
  let p95 = '—';
  if (summary) {
    if ('meanMs' in summary) {
      mean = milliseconds.format(summary.meanMs);
      p95 = milliseconds.format(summary.p95Ms);
    } else {
      mean = counts.format(summary.mean);
      p95 = counts.format(summary.p95);
    }
  }

  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{mean}</td>
      <td>{p95}</td>
      <td>{summary?.sampleCount ?? 0}</td>
    </tr>
  );
}

export function PerformanceMonitor({
  summary,
  gpuSupported,
  captureStatus,
  hasRecording,
  onRecord,
  onExport,
}: Props) {
  const isRecording = captureStatus === 'recording';
  const canExportPreviousRecording = captureStatus === 'empty' && hasRecording;

  return (
    <>
      <p className={styles.note}>Кадров в выборке: {summary.frameCount}</p>
      <table className={styles.timings} aria-label="Производительность кадра">
        <thead>
          <tr>
            <th scope="col">Метрика</th>
            <th scope="col">Среднее</th>
            <th scope="col">p95</th>
            <th scope="col">Замеры</th>
          </tr>
        </thead>
        <tbody>
          <MetricRow label="Интервал кадров, мс" summary={summary.frameInterval} />
          <MetricRow label="CPU, мс" summary={summary.cpu} />
          <MetricRow label="GPU, мс" summary={summary.gpu} unavailable={!gpuSupported} />
          <MetricRow label="Вызовы отрисовки" summary={summary.drawCalls} />
          <MetricRow label="Треугольники" summary={summary.triangles} />
        </tbody>
      </table>
      <p className={styles.note}>
        Интервал — время между завершениями отрисовки. CPU — время работы сцены в основном потоке.
        GPU и счётчики учитывают отрисовку неба и основной сцены. В p95 укладывается 95% замеров.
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
      <p className={styles.status} role="status">
        {recordingMessages[captureStatus]}
        {canExportPreviousRecording && ' Доступен экспорт предыдущей записи.'}
      </p>
    </>
  );
}
