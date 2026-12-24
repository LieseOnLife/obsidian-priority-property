# Priority Property

An Obsidian plugin that turns the `priority` property into a color-coded dropdown of priority levels.

## Usage

Enable the plugin and the `priority` property shows as a colored pill in:

- the Properties panel, in Reading view and Live Preview
- writable Bases table cells for `note.priority`; a pick writes to that row's note

Not covered: the raw YAML in Source mode, and Bases formula or file columns.

Click the pill (or focus it and press Enter or Space) to open a dropdown of your levels, each in its own color. The default levels are:

`0 - top`, `1 - Highest`, `2 - High`, `3 - Medium`, `4 - Low`, `5 - Lowest`

Picking a level writes that exact label as plain text to the note's frontmatter, for example `priority: 2 - High`. Closing the dropdown without picking changes nothing.

Values that aren't one of your labels are shown as they are and never rewritten until you pick a level:

- **Legacy pill** (dashed): an old `true` or `false` checkbox value. To change them all at once, see [Migrate](#migrate).
- **Unknown pill** (red outline): anything else, such as `2`, a list, or `2 - high`. Matching is exact, so case and spacing count.
- **Pick priority**: the property exists but is empty.

## Settings

Under **Settings → Priority Property** you can rename, recolor, add, delete and reorder the levels. Changes save as you make them, for this vault only, and open pills update right away.

- Renaming or deleting a level doesn't change your notes. A note with the old label keeps it and shows it as an unknown pill until you pick a level.
- Labels can't be blank or repeated. While one is, the row shows an error and the last valid levels stay in use.
- At least one level always stays.
- If Obsidian can't write the settings file, a message says your changes will be lost on restart. It goes away once a save works.
- **Reset levels** brings back the six default levels and their pink colors, after asking you to confirm.

## Migrate

If you used `priority` as a checkbox, the command **Migrate true/false priority values** turns those values into levels.

**Back up your vault first: the plugin can't undo a migration.**

1. Run the command. It lists every note whose `priority` is `true` or `false`, with what each value becomes.
2. Choose what `true` and `false` change to: one of your levels, or removing the property. At first, `true` becomes your second level (or your only one) and `false` is removed.
3. Press **Migrate**. Nothing changes before that. At the end you see how many notes changed, and which ones were skipped or failed.

Only real `true` and `false` values count, not text such as `"true"`. A note whose value changed after the list opened is skipped and left untouched. One that is no longer at its listed path is reported as failed, and a different note now in its place is left untouched too.

Obsidian rewrites the whole properties block of each note it changes, so YAML comments are lost, and quotes and spacing can change. The other properties keep their values, and the text below them stays as it is. If `priority` was the only property and you remove it, the empty block goes too.

## Property type

The plugin doesn't change the property's type. It never writes to `.obsidian/types.json`, and "Priority" never appears in the property type menu. Disable it and `priority` shows the normal editor again.
