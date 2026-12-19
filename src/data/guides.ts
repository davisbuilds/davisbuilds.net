import { FILM_HREF } from './harnessviz.ts';

export type Guide = { slug: string; href: string; title: string; description: string; length: string };

export const GUIDES: readonly Guide[] = [
  {
    slug: 'ui-ux-tips',
    href: '/guides/ui-ux-tips/',
    title: 'Sixteen UI/UX tips',
    description: 'Ten motion details and six laws of UX, each with a live demo and a switch that turns the idea off.',
    length: '16 tips',
  },
  {
    slug: 'harnessviz',
    href: FILM_HREF,
    title: 'One Turn',
    description: 'An animated film that follows one request through an AI coding-agent harness, drawn from the source of ten of them. Pick a harness and the scene redraws for it.',
    length: '7 chapters · 7½ min',
  },
];

export type Tip = {
  id: string;
  title: string;
  kind: 'motion' | 'law';
  rule: string;
  body: string;
  values: readonly (readonly [string, string])[];
};

export const UX_TIPS: readonly Tip[] = [
  {
    id: 'pulse', title: 'Pulse to confirm', kind: 'motion',
    rule: 'Answer every tap where the finger is.',
    body: 'A quick press-in, overshoot and settle, plus a ring that fades out, tells people the tap landed before any number elsewhere changes.',
    values: [['Scale', '<code>1 → 0.94 → 1.05 → 1</code> over about 300ms'], ['Ring', 'Scales to ~1.3× and fades over ~600ms'], ['Properties', 'Only <code>transform</code> and <code>opacity</code>'], ['Use for', 'Confirmations: add, copy, save, send. Not hovers.']],
  },
  {
    id: 'expand', title: 'Expand the same element', kind: 'motion',
    rule: 'Grow the thing they tapped instead of opening something new.',
    body: 'When a card morphs into its own detail view, the eye keeps its place: it knows where the content came from and where closing will put it back. A modal that fades in from nowhere breaks that thread.',
    values: [['Technique', 'FLIP: measure, apply the final layout, invert with a transform, play'], ['Libraries', 'Motion <code>layoutId</code>, the View Transitions API, Compose shared elements'], ['Timing', '350–450ms ease-out; fade details in once the frame settles']],
  },
  {
    id: 'crossfade', title: 'Crossfade icons with blur', kind: 'motion',
    rule: 'Swap icons as one motion, not two frames.',
    body: 'A hard swap reads as a flicker. Fading the old icon out while the new one scales in, with a little blur between, reads as a single transformation.',
    values: [['Outgoing', '<code>opacity 0</code>, <code>scale(.25)</code>, <code>blur(4px)</code>'], ['Incoming', 'The reverse, at the same time'], ['Timing', '200–250ms with a strong ease-out'], ['Cost', 'Animated blur is expensive; keep it small, 2–4px']],
  },
  {
    id: 'rubber', title: 'Rubber band past the edge', kind: 'motion',
    rule: 'At a boundary, resist instead of stopping dead.',
    body: 'A hard stop feels like the interface froze. Following the finger with growing resistance, then springing back, says “this is the end” while proving the input arrived.',
    values: [['Formula', '<code>(1 − 1 / (x·c / d + 1)) · d</code>'], ['Terms', '<code>x</code> past the edge, <code>d</code> viewport size, <code>c</code> stiffness'], ['Constant', '<code>c ≈ 0.55</code>, the value usually cited for iOS'], ['Release', 'Spring back to the edge, ~400–500ms']],
  },
  {
    id: 'masks', title: 'Reveal with masks', kind: 'motion',
    rule: 'Uncover content instead of fading it in.',
    body: 'Animating a clip moves the edge, not the content, so images and type stay sharp and in place while the direction adds intent.',
    values: [['Wipe', '<code>inset(0 100% 0 0) → inset(0)</code>'], ['Iris', '<code>circle(0%) → circle(80%)</code>'], ['Text lines', 'Each line in an <code>overflow: hidden</code> wrapper, staggered 60–80ms'], ['Soft edges', 'A <code>mask-image</code> gradient; clip-path edges are hard']],
  },
  {
    id: 'stage', title: 'Stage the focus', kind: 'motion',
    rule: 'When one thing matters, quiet everything else.',
    body: 'Dimming and shrinking the surroundings while the chosen element lifts directs attention without a page change, and makes the way back obvious.',
    values: [['Surroundings', '25–40% opacity and <code>scale(.95)</code>, 200–250ms'], ['Focus', '<code>scale(1.05)</code> and a soft shadow, 250–350ms'], ['Dismiss', 'Faster than it opened'], ['Avoid', 'Animating blur across many elements']],
  },
  {
    id: 'fitts', title: 'Fitts’s law', kind: 'law',
    rule: 'The time to hit a target depends on how far away and how small it is.',
    body: 'Movement time grows with the log of distance over width, so a bigger or closer control pays off. Run a dozen trials: your points should climb roughly in a line.',
    values: [['Formula', '<code>T = a + b · log₂(D / W + 1)</code>'], ['Primary actions', 'Large, and near the pointer or thumb'], ['Edges', 'With a mouse, screen edges are effectively infinite'], ['Touch', 'At least 44pt (Apple) or 48dp (Material)']],
  },
  {
    id: 'hicks', title: 'Hick’s law', kind: 'law',
    rule: 'Every option you add makes the choice slower.',
    body: 'Decision time grows with the log of the number of known choices. Scanning an unfamiliar list grows closer to linearly, which is why 16 options feels so much worse.',
    values: [['Formula', '<code>T = a + b · log₂(n + 1)</code>'], ['Cut', 'Remove options nobody picks'], ['Group', 'Chunk long lists; disclose the rest progressively'], ['Default', 'Highlight a recommended choice']],
  },
  {
    id: 'doherty', title: 'Doherty threshold', kind: 'law',
    rule: 'Respond within 400ms and people stay in flow.',
    body: 'A 1982 IBM study argued productivity soars when neither computer nor user waits on the other. When the server can’t be that fast, the interface can: update optimistically, confirm in the background.',
    values: [['0.1s', 'Feels instant'], ['0.4s', 'The target for staying in flow'], ['1s', 'Flow breaks; show progress'], ['Fixes', 'Optimistic updates, skeletons, prefetching']],
  },
  {
    id: 'easeout', title: 'Ease out on the way in', kind: 'motion',
    rule: 'Start fast, settle slowly.',
    body: 'All three dots take the same time. Ease-out covers most of the distance at once, so the interface seems to react immediately; ease-in barely moves at first, which reads as lag.',
    values: [['Entrances', '<code>cubic-bezier(.2, .8, .2, 1)</code>'], ['On screen', 'Ease-in-out'], ['Duration', '150–300ms; exits a little faster'], ['Avoid', 'Ease-in for anything that answers a click']],
  },
  {
    id: 'interrupt', title: 'Make animations interruptible', kind: 'motion',
    rule: 'If they change their mind mid-animation, turn around from where you are.',
    body: 'A transition retargets from its current value, so a half-open drawer simply reverses. A keyframe animation has fixed ends, so reversing it jumps.',
    values: [['Transitions', 'Anything users repeat: drawers, toggles, menus'], ['Keyframes', 'One-shot sequences: loaders, attention cues'], ['In JS', 'Springs and the Web Animations API retarget mid-flight']],
  },
  {
    id: 'origin', title: 'Open from the trigger', kind: 'motion',
    rule: 'Popovers should grow out of the button that opened them.',
    body: 'A menu that scales from its own center appears out of thin air. A <code>transform-origin</code> at the corner nearest the trigger ties cause to effect.',
    values: [['Origin', 'The edge nearest the trigger, e.g. <code>top left</code>'], ['Radix', '<code>var(--radix-popover-content-transform-origin)</code>'], ['Scale', 'From 0.85–0.95 with a fade; never from 0'], ['Exception', 'Modals aren’t anchored, so center is right']],
  },
  {
    id: 'swipe', title: 'Dismiss by speed, not just distance', kind: 'motion',
    rule: 'A quick flick means “close”, however short it was.',
    body: 'A fast 40px flick is as clear as a slow 200px drag. Track recent pointer velocity and dismiss on either a far enough drag or a fast enough flick.',
    values: [['Velocity', 'Over the last ~100ms; holding still reads as zero'], ['Thresholds', 'Here 0.5px/ms or 25% of the sheet'], ['Upward', 'Rubber band it instead of stopping dead'], ['Exit', 'Continue in the flick’s direction, quickly']],
  },
  {
    id: 'restorff', title: 'Von Restorff effect', kind: 'law',
    rule: 'The one that looks different is the one people remember.',
    body: 'Among similar items, the odd one out is most likely to be noticed and recalled. Highlight all three plans and the effect disappears.',
    values: [['Use for', 'The one key action per view'], ['Restraint', 'Every extra highlight weakens the others'], ['Not colour alone', 'Add a label, size or shape']],
  },
  {
    id: 'goal', title: 'Goal-gradient effect', kind: 'law',
    rule: 'People speed up as the finish line gets closer, even an illusory one.',
    body: 'In a 2006 café study, a 12-stamp card with 2 bonus stamps was finished faster than a plain 10-stamp card, though both need the same ten coffees.',
    values: [['Start with progress', 'Count steps already done'], ['Show what is left', 'Steps remaining, not just a bar'], ['Honesty', 'Fake head starts that people notice backfire']],
  },
  {
    id: 'postel', title: 'Postel’s law', kind: 'law',
    rule: 'Be liberal in what you accept and conservative in what you send.',
    body: 'A forgiving field cleans up brackets, dots and spaces and stores one format; a strict one makes the person do the computer’s job. For protocols the principle is contested (RFC 9413); for people typing, it holds.',
    values: [['Accept', 'Spaces, dashes, dots, brackets, country codes'], ['Normalise', 'On blur or submit; show the cleaned value'], ['Store', 'One format, such as E.164 <code>+15551234567</code>'], ['Still reject', 'What you can’t read, saying what is missing']],
  },
];

export const UX_SOURCES: readonly (readonly [string, string])[] = [
  ['Laws of UX: Fitts’s law', 'https://lawsofux.com/fittss-law/'],
  ['Laws of UX: Hick’s law', 'https://lawsofux.com/hicks-law/'],
  ['Laws of UX: Doherty threshold', 'https://lawsofux.com/doherty-threshold/'],
  ['Nielsen Norman Group: response time limits', 'https://www.nngroup.com/articles/response-times-3-important-limits/'],
  ['Emil Kowalski: the magic of clip-path', 'https://emilkowal.ski/ui/the-magic-of-clip-path'],
  ['Chrome for Developers: animating a blur', 'https://developer.chrome.com/blog/animated-blur/'],
  ['How UIScrollView works', 'https://medium.com/@esskeetit/how-uiscrollview-works-e418adc47060'],
  ['Taha Shashtari: card-to-modal transition', 'https://tahazsh.com/blog/smooth-card-to-modal-transition'],
  ['Motion: app store layout animation', 'https://motion.dev/tutorials/js-app-store-layout'],
  ['web.dev: animating modal views', 'https://web.dev/articles/animating-modal-views'],
  ['Material Design: animated icons', 'https://m2.material.io/design/iconography/animated-icons'],
  ['web.dev: Web Animations', 'https://web.dev/blog/web-animations'],
  ['Radix: Popover', 'https://www.radix-ui.com/primitives/docs/components/popover'],
  ['Zag bottom sheet: dismiss thresholds', 'https://cdn.jsdelivr.net/npm/@zag-js/bottom-sheet@1.33.1/src/bottom-sheet.types.ts'],
  ['Laws of UX: Von Restorff effect', 'https://lawsofux.com/von-restorff-effect/'],
  ['Laws of UX: Goal-gradient effect', 'https://lawsofux.com/goal-gradient-effect/'],
  ['Kivetz, Urminsky & Zheng (2006)', 'https://business.columbia.edu/sites/default/files-efs/pubfiles/1200/goalgradient.pdf'],
  ['Laws of UX: Postel’s law', 'https://lawsofux.com/postels-law/'],
  ['RFC 9413: Maintaining robust protocols', 'https://www.rfc-editor.org/rfc/rfc9413'],
];
