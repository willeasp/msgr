/** A word as it starts a line: "picture" is "Picture". */
export const capital = (word: string): string =>
  word.charAt(0).toUpperCase() + word.slice(1);
