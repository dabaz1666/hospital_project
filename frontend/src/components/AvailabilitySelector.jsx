const DAYS = [
  { key: "sunday", label: "ראשון" },
  { key: "monday", label: "שני" },
  { key: "tuesday", label: "שלישי" },
  { key: "wednesday", label: "רביעי" },
  { key: "thursday", label: "חמישי" },
  { key: "friday", label: "שישי" },
  { key: "saturday", label: "שבת" },
];

const STATUS_ORDER = ["available", "partial", "unavailable"];

const STATUS_LABELS = {
  available: "זמין",
  partial: "זמין חלקית",
  unavailable: "לא זמין",
};

export const INITIAL_AVAILABILITY = Object.fromEntries(
  DAYS.map(({ key }) => [key, "unavailable"]),
);

export function AvailabilitySelector({ value, onChange }) {
  const cycleStatus = (day) => {
    const currentIndex = STATUS_ORDER.indexOf(value[day]);
    const nextStatus = STATUS_ORDER[(currentIndex + 1) % STATUS_ORDER.length];
    onChange({ ...value, [day]: nextStatus });
  };

  return (
    <fieldset className="availability-selector">
      <legend>זמינות שבועית</legend>
      <p className="field-help">לחצו על יום כדי לעבור בין מצבי הזמינות.</p>

      <div className="availability-legend" aria-label="מקרא זמינות">
        {STATUS_ORDER.map((status) => (
          <span key={status} className={`availability-key availability-${status}`}>
            {STATUS_LABELS[status]}
          </span>
        ))}
      </div>

      <div className="availability-grid">
        {DAYS.map(({ key, label }) => {
          const status = value[key] ?? "unavailable";
          return (
            <button
              key={key}
              className={`availability-day availability-${status}`}
              type="button"
              onClick={() => cycleStatus(key)}
              aria-label={`${label}: ${STATUS_LABELS[status]}`}
            >
              <strong>{label}</strong>
              <span>{STATUS_LABELS[status]}</span>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
