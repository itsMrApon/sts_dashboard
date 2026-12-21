/** A source an answer cites: `[1]` in the text points at the citation with index 1. */
export interface Citation {
  id: string;
  index: number;
  url: string;
  title: string;
}

/** A follow-up the reader can pick under an answer. */
export interface SuggestedPrompt {
  id: string;
  label: string;
}
