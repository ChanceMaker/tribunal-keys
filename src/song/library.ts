/** Songs that come with the app, in public/songs/. All free to use (CC0); written for Tribunal Keys. */
export interface LibrarySong {
  id: string;
  title: string;
  file: string;
}

export const LIBRARY: LibrarySong[] = [
  { id: 'five-finger-warmup', title: 'Five-finger warm-up (beginner)', file: 'five-finger-warmup.musicxml' },
  { id: 'ode-to-joy-easy', title: 'Ode to Joy, easy (beginner)', file: 'ode-to-joy-easy.musicxml' },
];
