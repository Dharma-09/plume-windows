# src/core API index

Pure TypeScript port of the Mac app's `PlumeCore` (+ `Smart.swift`, `Format.swift`). No React, no Tauri, no DOM needed.
Import everything from `@/core` (`src/core/index.ts` re-exports every module). Data types are in `types.ts` (identical to the Mac JSON).

## Conventions (read once)

- **Ids** are UPPERCASE uuid strings. Create with `newId()`. Compare with `===`. `decodeWorkspace` uppercases ids it reads.
- **Dates inside the workspace are ISO strings** (`"2026-12-16T14:30:00.000Z"`). Everything *derived* (Quick Add drafts, meeting
  requests, reminders, `now` parameters) uses JS `Date`. Convert with `parseDate` / `tryParseDate` / `toISO`.
- **Local time**: day maths uses the viewer's local time zone (`dates.ts`). Every function that needs "now" takes `now: Date = new Date()`
  as its last parameter, so tests can pin it. The Swift `calendar:` parameter is gone (always local).
- **Mutating functions** (Swift `mutating func`) take the workspace/note FIRST and change it **in place** (made for an immer draft:
  `set(s => { toggleTask(s.ws, id) })`). They return what the Swift returned. They never replace the object you pass. Functions marked
  *(pure)* never change their arguments and return new values (items inside may be shared with the input, treat results as read-only).
- Swift's `Record` is `DbRecord`. Swift `Calendar`-less helpers keep their meaning; overloaded Swift names got distinct names (listed below).
- Optional fields are *absent* (or `null`) when unset: read with `x.due ?? null`, never rely on `"due" in x`. Setting `undefined`/`null`
  is fine; the encoder leaves unset fields out like the Mac.
- Text search (`localizedContains`, `searchWorkspace`, `matchingRecords`, find/replace) is case- and diacritic-insensitive.
- Locale: `setCoreLocale("en-US")` pins the locale for date wording, week start and d/m vs m/d. Default follows `navigator.language`.
- Ranges (`NSRange {location, length}`) are UTF-16 offsets into the string, same as the Mac's NSString (JS strings are UTF-16, so
  `textarea.selectionStart` maps directly).

Swift → TS name map for what was overloaded or lives on a type: `Workspace.task(id)`→`getTask(ws,id)`; `note/tag/folder/database(id)`→`getNote/getTag/getFolder/getDatabase`;
`Workspace.toggle`→`toggleTask`; `Workspace.tasks(on:)`→`tasksOn`; `Workspace.sorted`→`sortTasks`; `Workspace.search`→`searchWorkspace`;
`Workspace.trash(note:)/restore(note:)/deleteForever(note:)`→`trashNote/restoreNote/deleteNoteForever`; `Workspace.duplicate(note:)`→`duplicateNote`;
`Note.duplicate(ids)`→`duplicateBlocks`; `Note.move(id…)/move(ids…)`→`moveBlock/moveBlocks`; `Note.split/remove/shift/indent/turn/number(at:)`→`splitBlock/removeBlocks/shiftBlocks/indentBlocks/turnBlocks/numberAt`;
`Note.find/replace/replaceAll`→`findInNote/replaceMatch/replaceAllInNote`; `Note.plain(text)`→`plainLine`; `Note.plainText`→`notePlainText`;
`Note.wordCount/headings/hiddenBlocks`→`noteWordCount/noteHeadings/hiddenBlocks`; `Note.asTemplate / applied(to:)`→`noteAsTemplate / applyTemplateNote`;
`NoteTemplate.apply(to:)`→`applyNoteTemplate`; `Block.shortcut/parsed/checkedTodo`→`blockShortcut/parseBlock/checkedTodo`; `Block.codeLanguage`→`codeLanguage`;
`Database.rows/groups/value/matches`→`databaseRows/databaseGroups/propertyValue/recordMatches`; `Record[field]`→`recordValue/setRecordValue`;
`QuickAdd.parse`→`parseQuickAdd`; `Intent.classify`→`classifyIntent`; `MeetingRequest.parse/emails`→`parseMeetingRequest/emailsIn`; `Merge.workspace/items`→`mergeWorkspace/mergeItems`;
`Typewriter.x`→`typewriterX`; `PageReminder.parse/url/date/label`→`parsePageReminder/pageReminderUrl/pageReminderDate/pageReminderLabel`;
`InlineMarkdown.spans/setColor/colorSpans/withoutColor`→`inlineSpans/setColor/colorSpans/withoutColor`; `CodeHighlight.tokens`→`codeTokens`;
`Gallery.pages/builtIn`→`galleryPages/galleryBuiltIn`; `WorkspaceFile.encode/decode`→`encodeWorkspace/decodeWorkspace`.

---

## ids.ts
- `newId(): string` UPPERCASE uuid (`crypto.randomUUID().toUpperCase()`).
- `isUUID(s): boolean` spelled like a uuid (any case). `normalizeId(s)` uppercase it if it is a uuid, else return unchanged.

## dates.ts (replaces Swift `Calendar.current`; all local time)
- Locale: `setCoreLocale(tag?)`, `getCoreLocale()`, `isMonthFirstLocale()` ("3/4" = March 4 only for `-US`), `firstWeekday(locale?)` (1 Sun..7 Sat, Sunday fallback), `minimalDaysInFirstWeek(locale?)`.
- ISO: `parseDate(iso): Date` (throws), `tryParseDate(iso|null|undefined): Date|null` (accepts with/without fractions and offsets), `toISO(d): string` (`…:00.000Z`, as the Mac writes), `nowISO()`, `asDate(Date|iso)`, `timeIntervalSince1970(d)`.
- Build: `makeDate(y, month1to12, d, h=0, mi=0, s=0, ms=0)` (lenient roll-over), `startOfDay(d)`, `endOfDay(d)`, `setTime(d, h, m=0, s=0)`, `startOfWeek(d, first=firstWeekday())`, `startOfMonth(d)`, `endOfMonth(d)`, `startOfYear(d)`.
- Add: `addDays(d,n)` (DST-safe), `addWeeks`, `addMonths(d,n)` and `addYears` (clamp to month end: Jan 31 + 1 month = Feb 28), `addMinutes`, `addHours`, `addSeconds`. Consts `MS_MINUTE`, `MS_HOUR`, `MS_DAY`.
- Ask: `isSameDay(a,b)`, `isToday(d, now?)`, `isTomorrow`, `isYesterday`, `weekday(d)` (1 Sun..7 Sat), `isWeekend(d)` (Sat/Sun), `isLocaleWeekend(d, locale?)`, `daysInMonth(date)` / `daysInMonth(year, month1to12)`,
  `weekOfYear(d, first?, minDays?)`, `dayDiff(a,b)` (calendar days between the two days, ignores time), `wholeDaysBetween(a,b)` (Swift `dateComponents([.day])`), `nextWeekday(weekday1to7, from, strict=false)`, `minutesOfDay(d)`.

## text.ts (Foundation stand-ins)
- `NSRange {location,length}` + `nsRange, nsMax, nsIntersection, nsUnion, nsLocationIn, nsSubstring(s,r), nsReplace(s,r,rep), nsEqual`.
- `trimSpaces` (Swift `.whitespaces`, keeps newlines), `trimAll`, `trimChars(s, chars)`, `fold(s)` (lowercase, no accents), `localizedContains(hay, needle)` (empty needle: false),
  `equalsIgnoringCase`, `localizedStandardCompare(a,b): -1|0|1` (numeric-aware), `parseDouble(s): number|null` (Swift `Double(s)`), `parseInt10`, `swiftDouble(n)`, `capitalizeFirst`, `splitWords`, `escapeRegExp`,
  `deepClone(v)` (works on immer drafts), `deepEqual(a,b)` (Swift `==`; null == missing).
- Regex helpers: `rx(pattern, flags="i")`, `firstMatch(pattern, text, flags?)`, `allMatches`, `matchRange`, `regexTest`, `Match`, `WORD_CLASS`.

## workspace.ts (Workspace.swift)
Enums/constants: `PRIORITIES`, `PRIORITY_TITLES`, `priorityTitle(p)`, `TASK_STATUSES`, `statusTitle(s)` ("To Do", "In Progress"…), `TASK_REPEATS`, `repeatTitle(r)`, `repeatNext(repeat, date): Date|null`,
`BLOCK_KINDS`, `blockKindTitle(kind)` ("Heading 1"…), `blockKindSymbol(kind)` (SF Symbol name, a hint for icon choice).
Constructors (all give fresh `newId()` ids):
- `makeTask(title, due?: Date|iso)`, `makeSubtask(title, done=false)`, `makeBlock(kind="text", text="", ref?)`, `makeNote(title, icon="📝")` (one empty block), `makeFolder(name, icon="📁", parent?)`, `makeTag(name, color="blue")`, `makePersonLink(id,name)`,
  `makeWorkspace()` (empty), `starterWorkspace(now?)` (first-run content), `nextOrder()` (a task `order`, strictly increasing).
Reading *(pure)*: `taskDone(t)`, `taskImportant(t)` (high/urgent), `taskProgress(t): {done,total}`, `notePlainText(note)`, `blockShortcut(text): [BlockKind, textWithoutMarker] | null` ("# ", "- ", "[] ", "> ", "---"…),
`getTask/getNote/getTag/getFolder(ws, id)`, `overdue(ws, now?)`, `tasksOn(ws, day)`, `inbox(ws)`, `upcoming(ws, days=14, now?): {day:Date, tasks}[]`, `itemsInFolder(ws,id)`, `itemsTagged(ws,id)` (`{tasks, notes}`),
`sortTasks(list)` (done last, then due, priority, order), `searchWorkspace(ws, text): {tasks, notes}`, `habitsToday(ws, now?)`, `summaryCounts(ws, events, now?): {events, habits, important}`.
Changing *(in place)*: `toggleTask(ws, id, now?): TaskItem|undefined` (repeating tasks move to their next date; habits keep a streak; subtasks reset), `touchRecent(ws, id)` (12 kept), `deleteFolder(ws, id)`, `deleteTag(ws, id)`.

## pages.ts (Pages.swift)
- Tree *(pure)*: `childrenOf(ws, id|null)`, `ancestorsOf(ws, id)`, `isInside(ws, id, ancestor)`. *(in place)*: `removeNote(ws, id)` (sub-pages move up), `duplicateNote(ws, id): Note|undefined` (copy inserted before the original).
- Outline *(pure)*: `headingLevel(kind): 1|2|3|null`, `hiddenBlocks(note): Set<id>` (folded headings/toggles), `noteHeadings(note)`, `noteWordCount(note)`.
- Built-in templates: `NoteTemplate` = meeting|journal|project|weekly|reading|todo, `NOTE_TEMPLATES`, `noteTemplateTitle(t)`, `noteTemplateIcon(t)`, `noteTemplateBlocks(t, dayText)`, `applyNoteTemplate(template, note, today?)` *(in place)*.
- Saved templates *(pure)*: `noteAsTemplate(note): Note`, `applyTemplateNote(template: Note, page: Note): Note` (returns the filled page; keeps its id/place/typed title).
- Trash *(in place)*: `TRASH_DAYS`=30, `trashNote(ws, id, now?)` (with sub-pages), `restoreNote(ws, id, now?)`, `deleteNoteForever(ws, id)`, `purgeTrash(ws, now?)`.
- Tables: `class TableGrid { rows; static blank(); static fromText(text); text; width; set(r,c,v); addRow(at?); addColumn(at?); removeRow(i); removeColumn(i); markdown; equals(o) }` (a table block's `text` is tab/newline separated).
- Bookmarks: `LinkPreview {title, summary, image}`, `linkPreviewFromText(text)`, `linkPreviewText(p)`, `parseLinkPreview(html, baseUrl): LinkPreview`.
- History *(pure)*: `keepNoteVersion(versions, note, date?, limit=40): NoteVersion[]` (unchanged page keeps the list as is), `sortedVersions(list)` (newest first). File reading/writing is the platform layer's job (see `codec.ts` for the file text).

## inline.ts (Inline.swift) — markdown inside a block's text
- `inlineSpans(text): InlineSpan[]` where `InlineSpan {style, content: NSRange, markers: NSRange[]}`, `InlineStyle` = `{kind:"bold"|"italic"|"code"|"strike"} | {kind:"link", url} | {kind:"color", name}`.
  Syntax: `**b**`, `*i*`, `` `c` ``, `~~s~~`, `[t](url)`, bare `https://…`, `{red:words}`, `{blue_bg:words}`.
- `colorSpans(text)`, `withoutColor(text)`, `setColor(name|null, text, range): {text, range}` (null clears), `INLINE_COLORS`, `sameStyle(a,b)`.

## database.ts (Database.swift)
- `FIELD_KINDS`, `DATABASE_VIEWS`, `databaseViewSymbol(view)`, `DATABASE_TEMPLATES` (blank|notes|tasks|projects|contacts), `templateFields(t)`.
- `makeField(name, kind="text")`, `makeRecord(title="")`, `makeDatabase(name, template="blank")`, `databaseUsingTemplate(db, name)` (same fields/view, no records).
- Records: `recordValue(record, field): string`, `setRecordValue(record, field, value)` (empty removes; checkbox = "1"), `recordOccurs(record, day)`, `validationError(db, record): string|null`,
  `scheduledRecords(db)`, `recordCount(db, status)`, `getDatabase(ws,id)`, `matchingRecords(ws, text): {database, record}[]`.

## writing.ts (Writing.swift)
- Code: `CODE_LANGUAGES`, `codeTokens(code, language=""): {range, token: "keyword"|"string"|"comment"|"number"}[]`, `codeLanguage(block)` (from `block.ref`, "" if unknown).
- Reminders in a page (`[⏰ Tomorrow 9:00](plume://remind/2026-12-18T09:00)`): `PAGE_REMINDER_SCHEME`, `pageReminderUrl(date)`, `pageReminderDate(url): Date|null`, `parsePageReminder(text, now?): Date|null`
  ("tomorrow 9am", "in 2 hours", "friday 3pm", "dec 20 10:30"; a bare day = 9:00; null if not in the future), `pageReminderLabel(date, now?)`, `plainLine(text)` (markdown stripped, reminders removed),
  `pageReminders(ws, after=new Date()): {note, block, date, text}[]` soonest first.
- Find/replace *(in place)*: `findInNote(note, term, caseSensitive=false): FindMatch[]` (`{block, range}`; text blocks and tables), `replaceMatch(note, match, term, replacement, caseSensitive?): boolean`, `replaceAllInNote(note, term, replacement, caseSensitive?): number`.
- Database queries: `QUERY_OPS`, `queryOpTitle(op)`, `queryOpNeedsValue(op)`, `makeQueryFilter(property, op="contains", value="")` (property = "title"|"status"|"start"|"end"|field id), `makeRecordQuery()`, `queryIsEmpty(q)`,
  `propertyValue(db, property, record)`, `isNumericProperty(db, property)`, `recordMatches(db, record, filter)`, `databaseRows(db, query?)` (filtered + sorted, empties last), `databaseGroups(db, rows, property?): {key, title, rows}[]` (board columns).

## noteEditing.ts (NoteEditing.swift) — all *(in place)* on a `Note`
- `isWriting(kind)` (text-bearing kinds), `moveBlock(note, id, beforeId|null): boolean`, `moveBlocks(note, ids, beforeId|null): boolean`,
  `splitBlock(note, id, selection: NSRange, inserting=["",""]): id|null` (Return/paste: lines become blocks, markdown lines become the matching kinds; Return in an empty list item steps out),
  `insertImage(note, ref, atBlockId|null, selection?): id` (always leaves a block to type in; passing `note.id` puts it first),
  `removeBlocks(note, ids): id` (block to focus; page keeps one block), `duplicateBlocks(note, ids): id[]`, `shiftBlocks(note, ids, ±1): boolean`, `indentBlocks(note, ids, ±1)`, `turnBlocks(note, ids, kind)`.
- *(pure)*: `parseBlock(line): Block` (markdown line → block, 2 spaces = 1 indent), `checkedTodo(line): [checked, text]|null`, `orderedIds(note, ids)`, `numberAt(note, index): number` (list number, 0 if not numbered).
- Page links: `relabelLinks(ws, id, title): number` *(in place)* keeps `[Title](plume://note/ID)` titles in step; `backlinks(ws, id): Note[]` *(pure)*.
- Attachments (files are the platform layer's): `attachmentFileName(ref): "<UUID>.png"|null`, `attachmentRefs(ws): string[]`.

## quickAdd.ts (QuickAdd.swift)
- `parseQuickAdd(input, now?, defaultMinutes=60): Draft`. `Draft {title, whenSaid, start?, end?, allDay, location?, calendarHint?, isReminder, repeats?: Repeat, alertMinutes?, url?: string, notes?, priority?: 1|5|9, repeatsUntil?: Date}`;
  `Repeat` = daily|weekdays|weekly|monthly|yearly; `makeDraft(title, init?)`.
  Reads: "Lunch with Sam at Noma Fri 1pm for 90 min /work every week alert 10m until Dec 31 !!", "remind me to …", quoted titles, links, "1-3pm".
- `findLink(text)`, `class DateReader(now) { day(text): {date, range}|null; time(text): {hour, minute, after?, range}|null }` (days: today/tomorrow/weekdays/"next week"/"Dec 24"/"24/12"/"in 3 days"; times: 1pm/13:30/noon/"in 20 min"/"at 7").
  Deliberate fix vs the Mac: "day after tomorrow" is checked before "tomorrow" (the Mac read it as tomorrow).

## intent.ts / meetingRequest.ts / merge.ts / smart.ts
- `classifyIntent(text, now?): {kind:"task"|"event", text} | null` ("add task …", "remind me to …", "I have an interview on Dec 23 at 3 pm"). `text` is meant for `parseQuickAdd`.
- `parseMeetingRequest(input, now?): MeetingRequest|null` — `{title, start, end, hasTime, people: {name?, email?}[], topic, platform?: "teams"|"zoom"|"meet"|"jitsi"}`; `missingAddresses(req): string[]`, `personLabel(person)`, `emailsIn(text): string[]`.
- `mergeWorkspace(base, mine, theirs): Workspace` three-way merge by id (pure, returns new workspace), `mergeItems(base, mine, theirs, idOf?)`.
- Smart (Sources/Plume/Smart.swift): `looksLikeQuestion(text)`, `QUESTION_LEADS`, `smartRules(text, defaultMinutes=60, now?): Draft|null`, `smartUnderstand(text, defaultMinutes?, now?): {kind:"question"} | {kind:"add", draft}`,
  and for model help: `smartExtractPrompt(now?)` (system prompt), `extractJsonObject(reply)`, `smartDraftFromModel(reply, text, defaultMinutes?, now?): Draft|null` (reply JSON → Draft, corrected by Quick Add), `localISO(date)`.

## typewriter.ts (Typewriter.swift) — all *(pure)*, take/return `Block[]`
`typewriterEditableStart(blocks)`, `typewriterText(blocks)` (trailing plain paragraphs, one per line), `typewriterEarlier(blocks)`, `typewriterSheet(blocks): {number, earlier}`, `typewriterTear(blocks): Block[]` (divider + fresh paragraph),
`typewriterSheets(blocks): TypewriterSheet[]` (`{number, range:{start,end}, text, editable, words}`), `typewriterReplace(sheet, text, blocks)`, `typewriterApply(text, blocks): Block[]` (keeps block ids), `isPlainBlock(block)`, `typewriterLine(block)`.

## gallery.ts (Gallery.swift)
`GalleryItem/GalleryList/GalleryPage/GalleryPageBlock/GalleryTemplate` types, `decodeGalleryList(json)`, `decodeGalleryItem(json)`, `decodeGalleryTemplate(json)` (defaults filled),
`galleryPages(page, parentId?, folderId?, now?): Note[]` (page first, then sub-pages; `{{today}}` filled; unknown kinds become text), `galleryBuiltIn(now?): {item, page}[]` (the six built-in templates).

## format.ts (Format.swift + Foundation date wording; uses the core locale)
`formatTime(d)` ("3:30 PM"), `formatWeekdayMonthDay(d)` ("Wednesday, December 16"), `formatWeekdayDayMonthShort(d)` ("Fri, Dec 18"), `formatWeekdayWide(d)`, `formatDayMonthWide(d)`,
`dayTitle(day, now?)` ("Today"/"Tomorrow"/"Friday"/"Mon, Jan 4"), `dayDetail(day, now?)`, `spanText({allDay,start,end}, day)` ("All day", "9:30 AM – 10:00 AM", "From …", "Until …"), `soon(start, now?): "in 12 min"|"now"|null`,
`whenText(draft, now?)` (Quick Add preview line), `dueText(date, hasTime, now?)`, `repeatText(repeat)`, `minutesText(minutes)` ("45 min", "2 h", "2 d").

## naturalDate.ts — deterministic replacement for NSDataDetector dates
`parseNaturalDate(text, now?, {dayOnlyHour?, rollForward?}): {date, hasDay, hasTime, start, end} | null` (start/end = where the date words sit in `text`).
Understands: today, tonight (20:00), tomorrow/tmrw, yesterday, day after tomorrow, weekday names (+"next"/"this"; a weekday that is today means today), next week (Monday), next month (the 1st), "in N days/weeks/months",
"Dec 16", "16th of Dec 2027", "12/16" (month first only in US locales, else "16/12"), "2026-12-16", times "3pm", "3:30 pm", "at 3" (1-6 means afternoon), "15:30", noon, midnight, morning (9), afternoon (14), evening (18),
"in 2 hours / 20 min / half an hour". Limits: English only; no ranges ("3-5pm"), "this weekend", "last friday", "the 3rd", "end of month", holidays; month names need a day number; a date with no year is the next one not yet passed;
a time with no day is today (pass `rollForward` for "next time it is that"); words like "sun"/"tom" alone read as days.

## codec.ts (WorkspaceFile.encode/decode)
- `decodeWorkspace(jsonTextOrObject): Workspace` — fills defaults like the Mac's `init(from:)` (missing fields, unknown enum values → defaults), uppercases ids (also in `recent`, links, `values` keys, filter properties; leaves event ids, bookmark urls, contact ids alone),
  normalises dates to `…:00.000Z`. Throws `WorkspaceDecodeError` for non-JSON, a missing id/title/kind, or a date that is not a date.
- `encodeWorkspace(ws): string` — pretty-printed, keys sorted, `"key" : value`, `\/` escaped, unset optionals left out, empty arrays as `[\n\n  ]`: byte-compatible with the Mac's file layout. `workspaceToJSON(ws)` gives the plain object.
- `decodeNoteVersions(json): NoteVersion[]` (newest first; bad file → `[]`), `encodeNoteVersions(list): string` (page-history files, dates without fractions like Swift's `.iso8601`).

## Not here (platform layer's job)
`WorkspaceFile` I/O (iCloud/OneDrive folder, atomic save, NSFileCoordinator version check, History/ and Attachments/ files), EventKit, NSDataDetector links beyond http(s)/www, the on-device AI call itself.
