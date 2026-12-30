import { describe, expect, it } from "vitest";
import { buildVocabulary, suggest, typedWord, wordsOf } from "./suggest";

describe("word suggestions", () => {
  const vocab = buildVocabulary(["Call the dentist about the quarterly budget", "budget review with Sam", "budgeting spreadsheet", "quarterly budget"]);
  it("reads the words of a text", () => {
    expect(wordsOf("Don't forget: re-check the Q3 plan!")).toEqual(["don't", "forget", "re-check", "the", "plan"]);
  });
  it("finishes a word from the person's own words, the most used first", () => {
    expect(suggest("bud", vocab)).toBe("get");
    expect(suggest("quar", vocab)).toBe("terly");
  });
  it("falls back to common words", () => {
    expect(suggest("tomo", vocab)).toBe("rrow");
    expect(suggest("sched", vocab)).toBe("ule");
  });
  it("keeps the typed case and ignores capitals and short starts", () => {
    expect(suggest("Bud", vocab)).toBe("get");
    expect(suggest("BUD", vocab)).toBeNull();
    expect(suggest("bu", vocab)).toBeNull();
  });
  it("needs a longer word to offer", () => {
    expect(suggest("budget", buildVocabulary(["budgets"]))).toBeNull();
    expect(suggest("zzz", vocab)).toBeNull();
  });
  it("finds the word at the caret, and not for mentions or commands", () => {
    expect(typedWord("Send the repo")).toEqual({ word: "repo", start: 9 });
    expect(typedWord("Send the ")).toBeNull();
    expect(typedWord("hi @jo")).toBeNull();
    expect(typedWord("/hea")).toBeNull();
    expect(typedWord("see [[proj")).toBeNull();
    expect(typedWord("re-")).toBeNull();
  });
});
