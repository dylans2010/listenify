const paths = {
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  external: 'M7 17 17 7M7 7h10v10',
  down: 'M12 4v12m-5-5 5 5 5-5M5 20h14',
  search: 'm16 16 4 4M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  mix: 'M3 16c5 0 4-8 9-8h8m-3-3 3 3-3 3M3 8c5 0 4 8 9 8h8m-3-3 3 3-3 3',
  library: 'M5 4v16M10 4v16m5-15 4 14',
  lyrics: 'M4 5h16M4 10h12M4 15h16M4 20h9',
  shield: 'M12 3 5 6v5c0 4.5 2.8 7.7 7 10 4.2-2.3 7-5.5 7-10V6l-7-3Zm-3 9 2 2 4-4',
  phone: 'M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm2 15h2',
  laptop: 'M5 17V6h14v11M2 17h20l-2 3H4l-2-3Z',
  key: 'M14 14a5 5 0 1 0-5-5l-6 6v4h4v-3h3l2-2h2Zm2-6h.01',
  play: 'm9 5 11 7-11 7V5Z',
  next: 'm5 5 10 7-10 7V5Zm14 0v14',
  previous: 'm19 5-10 7 10 7V5ZM5 5v14',
  chevron: 'm9 5 7 7-7 7',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'm6 6 12 12M18 6 6 18',
} as const

export default function Symbol({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}
