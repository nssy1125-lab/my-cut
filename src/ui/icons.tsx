const P: Record<string, string> = {
  play: 'M7 4.5v15l12-7.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  undo: 'M3.5 8.5 8 5v7zM8 8.500h5.800a5.200 5.200 0 0 1 0 10.400H8.500',
  redo: 'M20.5 8.500 16 5v7zM16 8.500h-5.800a5.200 5.200 0 0 0 0 10.400h5.300',
  split: 'M12 3v18M7 8 4 12l3 4M17 8l3 4-3 4',
  cutL: 'M10 4v16M14 8h6M14 12h6M14 16h6M6 9l-3 3 3 3',
  cutR: 'M14 4v16M4 8h6M4 12h6M4 16h6M18 9l3 3-3 3',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  magnet: 'M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4zM6 8h4M14 8h4',
  fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z',
  eyeOff: 'M4 4l16 16M9.500 5.900A9 9 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-2.700 3.400M6.200 7.300A16 16 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 4-.9',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  unlock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 6.700-1.400',
  sound: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11',
  mute: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5',
  plus: 'M12 5v14M5 12h14',
  text: 'M5 7V5h14v2M12 5v14M9 19h6',
  music: 'M9 18V6l11-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0zM20 16a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z',
  film: 'M4 5h16v14H4zM8 5v14M16 5v14M4 9.500h4M4 14.500h4M16 9.500h4M16 14.500h4',
  layers: 'M3.500 4h12v10h-12zM8.500 17.500v2.500h12V9.500H19',
  spark: 'M10 4.500c.7 4.300 2.200 5.800 6.500 6.500-4.300.7-5.800 2.200-6.500 6.500-.7-4.300-2.200-5.800-6.500-6.500 4.300-.7 5.800-2.200 6.500-6.500zM18 15.500v5M15.500 18h5',
  bow: 'M4 6v12l8-6zM20 6v12l-8-6z',
  burst: 'M4 10v4M8 7v10M12 3.500v17M16 8v8M20 10.500v3',
  mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3',
  words: 'M4 6h16M4 10h10M4 14h16M4 18h7',
  caption: 'M3.500 5.500h17v13h-17zM7 14.500h4M13.500 14.500H17M7 11h2M11.500 11H17',
  out: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6',
  folder: 'M3.500 6.500h6l2 2.500h9v10h-17z',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M5.600 18.400l2.200-2.200M16.200 7.800l2.200-2.200',
  back: 'M15 5l-7 7 7 7',
  flag: 'M6 21V4h12l-2.500 4L18 12H6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  x: 'M6 6l12 12M18 6 6 18',
  dots: 'M6 12h.01M12 12h.01M18 12h.01',
  replay: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v4.500h4.500M10.500 9v6l4.500-3z',
  safe: 'M6 3h12v18H6zM6 7h12M6 16h12',
  link: 'M9 12h6M10 8H8a4 4 0 0 0 0 8h2M14 8h2a4 4 0 0 1 0 8h-2',
  first: 'M6 5v14M18 5l-8 7 8 7z',
  last: 'M18 5v14M6 5l8 7-8 7z',
  rotate: 'M19 12a7 7 0 1 1-2.200-5.100M19 4v4h-4',
}
const FILLED = new Set(['play', 'pause'])
export function Icon({ n, size = 16 }: { n: keyof typeof P | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={FILLED.has(n) ? 'currentColor' : 'none'} stroke={FILLED.has(n) ? 'none' : 'currentColor'} strokeWidth={n === 'dots' ? 2.600 : 1.700} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={P[n]} />
    </svg>
  )
}
