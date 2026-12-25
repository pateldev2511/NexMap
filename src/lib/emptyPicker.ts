/**
 * For `onClick` of a file input: empties it just before it opens, so that the same file can be
 * chosen again. Not after the choice, when a browser may let go of the file before it is read.
 */
export const emptyPicker = (e: { currentTarget: HTMLInputElement }): void => {
  e.currentTarget.value = '';
};
