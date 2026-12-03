/** The supplied signature. `tone` is the surface it sits on. */
export function Logo({ tone, width = 112 }: { tone: 'light' | 'dark'; width?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={tone === 'dark' ? '/brand/vise-logo-on-dark.svg' : '/brand/vise-logo-on-light.svg'}
      alt="Vise"
      width={width}
      height={Math.round((width * 420) / 1304)}
    />
  );
}
