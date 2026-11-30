export default function HeadCutoutIntensity({ id, value, onChange }: {
  id: string
  value: number
  onChange: (value: number) => void
}) {
  return <div className="admin-poster__sliders">
    <label htmlFor={id}>Head cutout intensity <output aria-hidden="true">{value}%</output></label>
    <input id={id} type="range" min="0" max="100" step="1" value={value}
      aria-describedby={`${id}-help`} onChange={event => onChange(Number(event.target.value))} />
    <small id={`${id}-help`} className="admin-poster__hint">Lower to keep more around the ears. Raise for a tighter cut.</small>
  </div>
}
