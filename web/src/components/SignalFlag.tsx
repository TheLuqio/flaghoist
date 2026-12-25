import { bucket } from '@flaghoist/sdk';

const BLUE = '#0b4ea2';
const YELLOW = '#ffc72c';
const RED = '#d4202f';
const WHITE = '#ffffff';
const INK = '#0a1f3c';

const colours = [
  [BLUE, YELLOW],
  [RED, WHITE],
  [YELLOW, INK],
  [WHITE, BLUE],
  [YELLOW, RED],
  [INK, WHITE],
  [BLUE, WHITE],
] as const;

// Shapes borrowed from signal flags at sea: easy to tell apart, even at a small size.
const shapes = [
  <path d="M24 0h24v32H24z" />,
  <path d="M0 16h48v16H0z" />,
  <path d="M0 0h24v16H0zM24 16h24v16H24z" />,
  <path d="M19 0h10v11h19v10H29v11H19V21H0V11h19z" />,
  <path d="M0 0h8l16 10.700L40 0h8v5.300L32 16l16 10.700V32h-8L24 21.300 8 32H0v-5.300L16 16 0 5.300z" />,
  <path d="M14 9h20v14H14z" />,
  <path d="M0 32 48 0v32z" />,
  <path d="M0 11h48v10H0z" />,
  <path d="M24 0 48 16 24 32 0 16z" />,
  <circle cx="24" cy="16" r="9" />,
];

/** Every flag key gets its own pattern, so flags can be recognised without reading. */
export function SignalFlag({ flagKey, raised }: { flagKey: string; raised: boolean }) {
  const number = bucket('pattern', flagKey);
  const [base, mark] = colours[number % colours.length]!;
  const shape = shapes[Math.floor(number / colours.length) % shapes.length]!;
  return (
    <svg
      className={raised ? 'signal raised' : 'signal'}
      viewBox="0 0 48 32"
      width="48"
      height="32"
      aria-hidden="true"
    >
      <rect width="48" height="32" fill={base} />
      <g fill={mark}>{shape}</g>
      <rect x=".5" y=".5" width="47" height="31" fill="none" stroke={INK} strokeOpacity=".35" />
    </svg>
  );
}
