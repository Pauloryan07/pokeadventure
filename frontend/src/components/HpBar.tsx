interface HpBarProps {
  current: number;
  max: number;
  size?: 'sm' | 'md';
}

export function HpBar({ current, max, size = 'md' }: HpBarProps) {
  const safeMax = Math.max(1, max);
  const clamped = Math.max(0, Math.min(safeMax, current));
  const percent = (clamped / safeMax) * 100;

  let colorClass = 'hp-fill--high';
  if (percent < 20) {
    colorClass = 'hp-fill--low';
  } else if (percent <= 50) {
    colorClass = 'hp-fill--mid';
  }

  return (
    <div className={`hp-bar-track hp-bar-track--${size}`} role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={safeMax}>
      <span className="hp-label">HP</span>
      <div className="hp-rail">
        <div className={`hp-fill ${colorClass}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
