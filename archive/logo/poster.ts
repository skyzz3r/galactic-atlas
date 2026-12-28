/**
 * The logotype, drawn for this map after the tapering title of the film's first posters:
 * slabs cut apart by hairlines, with pinched counters and neighbours that grow together.
 *
 * Each letter is drawn upright in its row, across in the row's own units and down from 0 to 100.
 * A row is then stretched to the full width and laid on a plane that runs away from you, as the
 * opening crawl does. travel() moves a point along that plane, so the letters can arrive on it.
 */
export const W = 1200, H = 500
/** How wide the top is against the foot. */
const TOP = 0.56

const ROWS: { y: number; h: number; end: number; letters: Record<string, string> }[] = [
  { y: 0, h: 195, end: 1130, letters: {
    G: 'M182 0L62 0C24 0 0 16 0 40L0 70C0 90 18 100 50 100L142 100L163.6 46L104 46L104 72C104 80 78 80 78 70L78 32C78 21 107 21 107 30L107 35L168 35Z',
    A: 'M194 0L280 0L320 100L268 100L262 81L212 81L206 100L154 100ZM237 34L252 61L222 61Z',
    L: 'M292 0L374 0L392 72L436 72L434 100L332 100Z',
    A2: 'M452 0L546 0L612 100L560 100L552 81L504 81L498 100L446 100ZM505 34L533 61L500 61Z',
    CT: 'M866 0L620 0C588 0 568 10 578 32L602 70C612 90 630 100 662 100L744 100L744 62L706 62L706 71C706 80 682 80 679 70L673 33C671 21 702 21 703 30L704 37L744 37L744 24L757 24L757 100L836 100L836 24L866 24Z',
    I: 'M878 0L956 0L956 100L878 100Z',
    C2: 'M1088 0L1030 0C992 0 968 14 968 38L968 66C968 88 986 100 1020 100L1130 100L1130 62L1088 62L1088 71C1088 80 1060 80 1060 70L1060 32C1060 21 1088 21 1088 30L1088 37L1130 37L1130 26C1130 10 1116 0 1088 0Z',
  } },
  { y: 206, h: 294, end: 1008, letters: {
    AT: 'M0 0L118 0L222 80L222 23L160 23L130 0L354 0L354 23L320 23L320 100L166 100L154 81L92 81L86 100L0 100ZM86 34L120 61L82 61Z',
    L2: 'M366 0L464 0L464 71L527 71L522 100L366 100Z',
    A4: 'M552 0L664 0L780 100L696 100L684 81L626 81L620 100L534 100ZM620 34L652 61L612 61Z',
    S: 'M915 0L712 0C688 0 680 3 688 12L711 30C726 44 758 52 800 52L850 52C868 52 884 54 892 58C902 64 900 71 884 72C872 73 856 71 852 61L749 61L776 84C788 96 802 100 828 100L982 100C1002 100 1012 95 1006 84C992 58 972 34 928 34L850 34C838 33 824 30 824 25C826 20 858 21 862 29L972 29L963 14C957 5 945 0 915 0Z',
  } },
]

/** How large a point at this height is seen, against the foot of the plane. */
const near = (y: number) => TOP + (1 - TOP) * (y / H)

/** Where a point is seen after moving `d` along the plane: away from you, or towards and under you if negative. */
export function travel(x: number, y: number, d: number): [number, number] {
  const s = near(y), t = s / Math.max(0.02, 1 + d * s)
  return [W / 2 + ((x - W / 2) * t) / s, (H * (t - TOP)) / (1 - TOP)]
}

/** Every letter as it is seen at rest; how far it stands from the middle of its row; how near its foot comes. */
export const LETTERS = ROWS.flatMap(({ y, h, end, letters }, row) => Object.entries(letters).map(([id, d], i, all) => ({
  id, row, out: Math.abs(i - (all.length - 1) / 2), foot: near(y + h),
  d: d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, u, v) => { const py = y + (v * h) / 100; return `${(W / 2 + ((u / end) * W - W / 2) * near(py)).toFixed(1)} ${py.toFixed(1)}` }),
})))
