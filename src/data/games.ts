export type Game = { slug: string; repo: string; sha: string; play: string; length: string; tagline: string };

export const GAMES: readonly Game[] = [
  {
    slug: 'bit-by-bit',
    repo: 'https://github.com/davisbuilds/bit-by-bit',
    sha: '7888bdb812f530b24bcf6e55af77bca17cdad546',
    play: 'Browser · touch or keyboard',
    length: '34 levels',
    tagline: 'A puzzle game where you are the algorithm, against an adversary who always arranges the worst case.',
  },
];
