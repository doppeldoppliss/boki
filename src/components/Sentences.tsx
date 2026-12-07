/** 解説を1文ずつ行に分けて出す（揺れる車内でも、どの式を読んでいたか見失いにくくする）。データは変えない */
export function Sentences({ text, className = 'text-base' }: { text: string; className?: string }) {
  const sentences = text
    .split(/(?<=。)(?![」』）)])/)
    .map((s) => s.trim())
    .filter((s) => s !== '')
  return (
    <div className="space-y-1.5">
      {sentences.map((s, i) => (
        <p key={i} className={`whitespace-pre-wrap leading-relaxed ${className}`}>
          {s}
        </p>
      ))}
    </div>
  )
}
