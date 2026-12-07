/** Size of the orb parked in the board corner, and the size it takes at the top of the panel. */
export const PARKED_ORB_SIZE = 56
/**
 * Below `md` the orb sits on the same row as the Help button (40px) and the toolbar (44px high): at
 * 56px it crushes its neighbours, at 48 it stays the biggest without dominating them, and it is still a
 * comfortable touch target.
 */
export const PARKED_ORB_SIZE_MOBILE = 48
export const HEADER_ORB_SIZE = 30
/**
 * Size it takes in the stack, in place of the loader dots, for the length of a turn. 24px is not
 * arbitrary: the svg box is 1.8 times the diameter, so the bloom overflows by 9.6px on each side, which
 * is all the stack's `px-3` can absorb without clipping it.
 */
export const LOADER_ORB_SIZE = 24
/** Size of the welcome orb, which holds the screen during the first turn. */
export const WELCOME_ORB_SIZE = 72
