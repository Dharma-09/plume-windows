import { describe, expect, it } from "vitest";
import { makeBlock, makeNote, numberAt } from "@/core";
import type { Block, Note } from "@/core/types";
import {
  backspaceAtStart, blocksMarkdown, colorBackground, colorText, colorTitle, htmlHasStructure, htmlToMarkdownLines, inlineHtml, linesToBlocks,
  listNumbers, makeLink, mentionAfter, mentionBefore, mentionRanges, mentionText, mentionTrigger, mergeIntoPrevious, mergeNext, noteMarkdown,
  runsHtml, slashMatches, slashOpensAt, styleRuns, textLines, typedShortcut, webPageHtml, wrapMarker, fileName, markdownTableText,
} from "./model";

const note = (blocks: Block[], title = "Page"): Note => { const n = makeNote(title); n.blocks = blocks; return n; };
const b = (kind: Block["kind"], text = "", extra: Partial<Block> = {}): Block => ({ ...makeBlock(kind, text), ...extra });

describe("colours", () => {
  it("names and CSS", () => {
    expect(colorTitle("")).toBe("Default");
    expect(colorTitle("red")).toBe("Red");
    expect(colorTitle("blue_bg")).toBe("Blue background");
    expect(colorText("red")).toBe("var(--c-red)");
    expect(colorText("red_bg")).toBeNull();
    expect(colorBackground("red_bg")).toBe("var(--c-red-bg)");
    expect(colorBackground("nope_bg")).toBeNull();
  });
});

describe("list numbers", () => {
  it("match core numberAt for every block", () => {
    const blocks = [b("numbered"), b("numbered"), b("bullet", "", { indent: 1 }), b("numbered", "", { indent: 1 }), b("numbered"), b("text"), b("numbered")];
    const n = note(blocks);
    expect(listNumbers(blocks)).toEqual(blocks.map((_, i) => numberAt(n, i)));
    expect(listNumbers(blocks)).toEqual([1, 2, 0, 1, 3, 0, 1]);
  });
});

describe("markdown out", () => {
  it("writes every kind", () => {
    const n = note([
      b("heading1", "Title"), b("bullet", "one"), b("bullet", "nested", { indent: 1 }), b("numbered", "a"), b("numbered", "b"),
      b("todo", "done", { checked: true }), b("quote", "q"), b("code", "x = 1", { ref: "Python" }), b("divider"),
      b("callout", "note", { ref: "⚠️" }), b("text", "{red:hot} **bold**"), b("table", "a\tb\nc\td"),
    ], "My page");
    expect(noteMarkdown(n)).toBe([
      "# My page", "", "# Title", "- one", "  - nested", "1. a", "2. b", "- [x] done", "> q", "```python\nx = 1\n```", "---", "> ⚠️ note",
      "hot **bold**", "| a | b |\n| --- | --- |\n| c | d |",
    ].join("\n"));
  });
  it("makes file names safe", () => {
    expect(fileName({ title: 'a/b:c*"' }, "md")).toBe("a-b-c--.md");
    expect(fileName({ title: "" }, "html")).toBe("Untitled.html");
  });
});

describe("html out", () => {
  it("styles inline markdown and escapes the rest", () => {
    expect(inlineHtml("**b** *i* `c` ~~s~~ [x](https://a.com) [p](plume://note/1) <tag>"))
      .toBe('<strong>b</strong> <em>i</em> <code>c</code> <del>s</del> <a href="https://a.com">x</a> p &lt;tag&gt;');
  });
  it("groups lists and leaves out blocks with no web form", () => {
    const n = note([b("bullet", "a"), b("bullet", "b"), b("numbered", "c"), b("todo", "d", { checked: true }), b("text", "p"), b("toc"), b("image", "cap", { ref: "data:image/png;base64,AA" })], "T <1>");
    const html = webPageHtml(n, (r) => r ?? null);
    expect(html).toContain("<title>T &lt;1&gt;</title>");
    expect(html).toContain("<ul>\n<li>a</li>\n<li>b</li>\n</ul>\n<ol>\n<li>c</li>\n</ol>\n");
    expect(html).toContain('<ul class="todo">\n<li><input type="checkbox" disabled checked> d</li>\n</ul>\n<p>p</p>');
    expect(html).toContain('<figure><img src="data:image/png;base64,AA" alt="cap"><figcaption>cap</figcaption></figure>');
    expect(html).not.toContain("<script");
  });
});

describe("paste in", () => {
  it("splits Windows line ends", () => { expect(textLines("a\r\nb\rc\n")).toEqual(["a", "b", "c", ""]); });
  it("turns HTML into markdown lines", () => {
    const html = `<h1>Head</h1><p>Some <b>bold</b> and <a href="https://x.org">a link</a>.</p>
      <ul><li>one</li><li>two<ul><li>deep</li></ul></li></ul><ol><li>first</li></ol>
      <ul><li><input type="checkbox" checked> done</li></ul><blockquote>wise</blockquote><hr><pre>code\nmore</pre>`;
    expect(htmlToMarkdownLines(html)).toEqual([
      "# Head", "Some **bold** and [a link](https://x.org).", "- one", "- two", "  - deep", "1. first", "- [x] done", "> wise", "---", "code", "more",
    ]);
  });
  it("knows when HTML is worth converting", () => {
    expect(htmlHasStructure("<p>plain</p>")).toBe(false);
    expect(htmlHasStructure("<ul><li>x</li></ul>")).toBe(true);
  });
  it("makes blocks of lines: markdown, fenced code and tables", () => {
    const blocks = linesToBlocks(["# T", "- [ ] todo", "```js", "let a", "```", "| a | b |", "| --- | --- |", "| 1 | 2 |", "plain"]);
    expect(blocks.map((x) => x.kind)).toEqual(["heading1", "todo", "code", "table", "text"]);
    expect(blocks[2].text).toBe("let a");
    expect(blocks[2].ref).toBe("Js");
    expect(blocks[3].text).toBe("a\tb\n1\t2");
    expect(markdownTableText(["not a table"])).toBeNull();
  });
});

describe("inline editing", () => {
  it("wraps and unwraps a marker", () => {
    const on = wrapMarker("say hi now", { location: 4, length: 2 }, "**");
    expect(on).toEqual({ text: "say **hi** now", sel: { location: 6, length: 2 } });
    expect(wrapMarker(on.text, on.sel, "**")).toEqual({ text: "say hi now", sel: { location: 4, length: 2 } });
  });
  it("makes a link with the address selected", () => {
    expect(makeLink("see docs", { location: 4, length: 4 }, null)).toEqual({ text: "see [docs](https://)", sel: { location: 11, length: 8 } });
    expect(makeLink("x", { location: 1, length: 0 }, "https://a.b/c").text).toBe("x[link](https://a.b/c)");
    expect(makeLink("x", { location: 1, length: 0 }, "not a url").text).toBe("x[link](https://)");
  });
  it("treats page mentions as one piece", () => {
    const t = "go [Plan](plume://note/ABC) now";
    expect(mentionRanges(t)).toEqual([{ location: 3, length: 24 }]);
    expect(mentionBefore(t, 27)).toEqual({ location: 3, length: 24 });
    expect(mentionBefore(t, 3)).toBeNull();
    expect(mentionAfter(t, 3)).toEqual({ location: 3, length: 24 });
    expect(mentionRanges("[web](https://x.com)")).toEqual([]);
    expect(mentionText("A [b]", "plume://note/1")).toBe("[A (b)](plume://note/1) ");
  });
});

describe("styled runs", () => {
  it("cover the text exactly and mark styles", () => {
    const t = "a **b** {red:c} [d](plume://note/X)";
    const runs = styleRuns(t, { kind: "text" });
    expect(runs.map((r) => r.text).join("")).toBe(t);
    expect(runs.find((r) => r.text === "b")!.cls).toBe("b");
    expect(runs.find((r) => r.text === "**")!.cls).toBe("mk");
    expect(runs.find((r) => r.text === "c")!.cls).toBe("fg-red");
    expect(runs.find((r) => r.text === "{red:")!.cls).toBe("mkh");
    expect(runs.find((r) => r.text === "d")).toMatchObject({ cls: "mention", href: "plume://note/X" });
  });
  it("highlight what the find bar found", () => {
    const runs = styleRuns("Café cafe", { kind: "text", find: "cafe", findCurrent: { location: 5, length: 4 } });
    expect(runs.map((r) => r.cls)).toEqual(["found", "", "cur found"]);
  });
  it("colour code", () => {
    const runs = styleRuns('let s = "x"', { kind: "code", language: "JavaScript" });
    expect(runs.some((r) => r.cls === "tk-keyword" && r.text === "let")).toBe(true);
    expect(runs.some((r) => r.cls === "tk-string")).toBe(true);
  });
  it("serialise the way the browser does", () => {
    const t = "a<b> & **c**\n";
    const html = runsHtml(styleRuns(t, { kind: "text" }), t);
    const div = document.createElement("div");
    div.innerHTML = html;
    expect(div.innerHTML).toBe(html);
    expect(div.textContent).toBe(t);
  });
});

describe("keys", () => {
  it("backspace at the start follows Notion", () => {
    expect(backspaceAtStart(b("bullet", "x"), b("text"))).toBe("turnText");
    expect(backspaceAtStart(b("text", "x", { indent: 1 }), b("text"))).toBe("outdent");
    expect(backspaceAtStart(b("text", "x"), b("text", "y"))).toBe("merge");
    expect(backspaceAtStart(b("text", "x"), b("divider"))).toBe("pickPrevious");
    expect(backspaceAtStart(b("text", ""), b("image"))).toBe("removeAndPickPrevious");
    expect(backspaceAtStart(b("text", "x"), null)).toBe("none");
  });
  it("merges with the block above, skipping folded ones", () => {
    const a = b("text", "one"), h = b("text", "hidden"), c = b("text", "two");
    const n = note([a, h, c]);
    expect(mergeIntoPrevious(n, c.id, new Set([h.id]))).toEqual({ id: a.id, caret: 3 });
    expect(n.blocks.map((x) => x.text)).toEqual(["onetwo", "hidden"]);
    expect(mergeIntoPrevious(n, n.blocks[0].id)).toBeNull();
  });
  it("delete at the end pulls the next block up", () => {
    const a = b("text", "ab"), c = b("bullet", "cd"), d = b("divider");
    const n = note([a, c, d]);
    expect(mergeNext(n, a.id)).toBe(2);
    expect(n.blocks.map((x) => x.text)).toEqual(["abcd", ""]);
    expect(mergeNext(n, a.id)).toBeNull();
  });
  it("markdown shortcuts only turn plain text", () => {
    expect(typedShortcut("text", "# Hi")).toEqual(["heading1", "Hi"]);
    expect(typedShortcut("text", "---")).toEqual(["divider", ""]);
    expect(typedShortcut("bullet", "# Hi")).toBeNull();
  });
  it("opens the slash menu at a word start", () => {
    expect(slashOpensAt("/", 1)).toBe(0);
    expect(slashOpensAt("ab /", 4)).toBe(3);
    expect(slashOpensAt("a/b", 2)).toBeNull();
    expect(slashMatches(["text", "heading1", "todo"], (k) => (k === "todo" ? "To-do" : k === "heading1" ? "Heading 1" : "Text"), "head")).toEqual(["heading1"]);
  });
  it("opens the link picker on [[ and a word-start @", () => {
    expect(mentionTrigger("see [[", 6)).toEqual({ range: { location: 4, length: 2 }, dates: false });
    expect(mentionTrigger("hi @", 4)).toEqual({ range: { location: 3, length: 1 }, dates: true });
    expect(mentionTrigger("me@x", 3)).toBeNull();
  });
});

describe("blocks markdown nests by indent", () => {
  it("indents two spaces a level", () => {
    expect(blocksMarkdown([b("todo", "a"), b("todo", "b", { indent: 2 })])).toBe("- [ ] a\n    - [ ] b");
  });
});

describe("pictures kept as attachments (as the Mac does)", () => {
  const id = "0e6d3a52-4d5a-4b5a-9f00-123456789abc";
  it("markdown points at Attachments/<UUID>.png", () => {
    expect(blocksMarkdown([b("image", "cap", { ref: id })])).toBe("![cap](Attachments/0E6D3A52-4D5A-4B5A-9F00-123456789ABC.png)");
  });
  it("a page keeps only the id, and a web page file inlines the picture through the resolver", () => {
    const html = webPageHtml(note([b("image", "cap", { ref: id })]), (ref) => (ref === id ? "data:image/png;base64,AA" : null));
    expect(html).toContain('<img src="data:image/png;base64,AA" alt="cap">');
  });
});
