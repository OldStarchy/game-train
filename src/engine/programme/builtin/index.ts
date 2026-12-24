import type { Programme } from '../schema';
import { categoryBoard } from './categoryBoard';
import { closest } from './closest';
import { drawAndVote } from './drawAndVote';
import { quizNight } from './quizNight';

/** Games ready to play. Editing one makes a copy, saved as the host's own. */
export const BUILT_IN: readonly { id: string; programme: Programme }[] = [
	{ id: 'quiz-night', programme: quizNight },
	{ id: 'category-board', programme: categoryBoard },
	{ id: 'closest-wins', programme: closest },
	{ id: 'draw-and-vote', programme: drawAndVote },
];
