# Priority Property

An Obsidian plugin that turns the `priority` property into a color-coded dropdown of priority levels.

## Usage

Enable the plugin and the `priority` property shows as a colored pill in:

- the Properties panel, in Reading view and Live Preview
- writable Bases table cells for `note.priority`; a pick writes to that row's note

Not covered: the raw YAML in Source mode, and Bases formula or file columns.

Click the pill (or focus it and press Enter or Space) to open a dropdown of the six levels, each in its own color:

`0 - top`, `1 - Highest`, `2 - High`, `3 - Medium`, `4 - Low`, `5 - Lowest`

Picking a level writes that exact label as plain text to the note's frontmatter, for example `priority: 2 - High`. Closing the dropdown without picking changes nothing.

Values that aren't one of the six labels are shown as they are and never rewritten until you pick a level:

- **Legacy pill** (dashed): an old `true` or `false` checkbox value.
- **Unknown pill** (red outline): anything else, such as `2`, a list, or `2 - high`. Matching is exact, so case and spacing count.
- **Pick priority**: the property exists but is empty.

The plugin doesn't change the property's type. It never writes to `.obsidian/types.json`, and "Priority" never appears in the property type menu. Disable it and `priority` shows the normal editor again.
