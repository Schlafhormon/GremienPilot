interface TopSelectProps {
  tops: string[];
  selected: number;
  onChange: (index: number) => void;
}

export default function TopSelect({ tops, selected, onChange }: TopSelectProps) {
  return (
    <select aria-label="Tagesordnungspunkt auswählen" value={selected}
      onChange={event => onChange(Number(event.target.value))}
      className="w-full min-w-0 rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm lg:hidden">
      {tops.map((top, index) => <option key={index} value={index}>{index + 1} · {top}</option>)}
    </select>
  );
}
