export const lyricPhase = (row: number, active: number) => row < active ? 'past' : row === active ? 'current' : 'future'

// Karaoke extends LX's current-line palette to all completed lines.
export const highlightLine = (phase: ReturnType<typeof lyricPhase>, karaoke: boolean) =>
  phase === 'current' || (karaoke && phase === 'past')
