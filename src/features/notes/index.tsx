// Notes area: the block editor and everything around pages (see SPEC.md, row "notes").
import "./notes.css";
import { registerNewNote } from "@/store/nav";
import type { Note } from "@/core/types";
import { createNote } from "./state";
import { noteMarkdown } from "./model";

export { NotesPage, PAGE_DRAG } from "./NotesPage";
export { NoteEditor } from "./NoteEditor";
export { ShortcutsSheet } from "./Sheets";
export { TrashPage, TrashToast } from "./Trash";
export { addNote, createNote, deleteNote, commitNote, type NewNoteOptions } from "./state";
export { blocksMarkdown, noteMarkdown, webPageHtml, htmlToMarkdownLines } from "./model";
export { BLOCK_DRAG } from "./BlockRow";

/** A page as markdown ("# Title" then its blocks), for copying out and exporting. */
export const exportMarkdown = (note: Note): string => noteMarkdown(note);

// nav.newNote creates pages through here (with the Settings › Notes & pages defaults)
registerNewNote((o) => createNote(o).id);
