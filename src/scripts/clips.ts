const still = matchMedia('(prefers-reduced-motion: reduce)');
const clips = [...document.querySelectorAll<HTMLVideoElement>('video[data-clip]')];
const seen = new Map<HTMLVideoElement, boolean>();

const sync = (v: HTMLVideoElement) => {
  if (seen.get(v) && !still.matches) v.play().catch(() => {});
  else v.pause();
};

const watch = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const v = e.target as HTMLVideoElement;
    seen.set(v, e.isIntersecting);
    sync(v);
  }
}, { threshold: 0.25 });

for (const v of clips) {
  v.muted = true;
  watch.observe(v);
}
still.addEventListener('change', () => clips.forEach(sync));
document.addEventListener('visibilitychange', () => clips.forEach((v) => (document.hidden ? v.pause() : sync(v))));

export {};
