export function progressValueFrom(message: string) {
  const match = message.match(/(?:^|\s)(\d{1,3})%/)
  return match ? Math.min(100, Number(match[1])) : null
}

export function ModelProgressBar({ label, value }: { label: string; value: number | null }) {
  return <div className={`model-progress${value === null ? ' is-indeterminate' : ''}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined} aria-valuetext={value === null ? 'In progress' : `${value}%`}>
    <span style={value === null ? undefined : { width: `${value}%` }} />
  </div>
}
