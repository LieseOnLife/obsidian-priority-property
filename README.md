# Priority Property

An Obsidian plugin that shows a note's `priority` property as a colored pill. Click the pill to pick a level from a dropdown.

<img src="docs/screenshots/properties.png" width="488" alt="The Properties panel of a note called Repaint the shed. The priority property is a pink pill that says 3 - Medium.">

## Install

You need Obsidian 1.15.1 or later. The plugin isn't in Obsidian's community plugin list, so install it by hand or with BRAT. BRAT needs a published release. If the [Releases page](https://github.com/LieseOnLife/obsidian-priority-property/releases) is empty, build the plugin and install it by hand.

### By hand

1. Get `main.js`, `manifest.json` and `styles.css`. Either download them from the latest release, or build them: clone this repository and run `npm ci` and `npm run build` in it (you need [Node.js 26](#development)). The three files are then in the repository folder.
2. In your vault, create the folder `.obsidian/plugins/priority-property/` and put the three files in it. `.obsidian` is a hidden folder, so your file manager may not show it.
3. Restart Obsidian.
4. Go to **Settings → Community plugins**. Turn on community plugins if they're off, then switch on **Priority Property**.

### With BRAT

[BRAT](https://github.com/TfTHacker/obsidian42-brat) is a community plugin that installs other plugins from GitHub and can keep them up to date.

1. Install and enable BRAT.
2. In BRAT's settings, choose **Add beta plugin** and enter `LieseOnLife/obsidian-priority-property`.
3. Pick the latest version and choose **Add plugin**.
4. If it isn't on yet, switch on **Priority Property** under **Settings → Community plugins**.

## Usage

Add a property called `priority` to a note. It shows as a pill in the Properties panel, in Reading view and Live Preview.

Click the pill, or focus it and press Enter or Space, to open the dropdown. Picking a level saves its label as plain text in the note, for example `priority: 2 - High`. Closing the dropdown without picking changes nothing.

<img src="docs/screenshots/dropdown.png" width="354" alt="The open dropdown under a priority pill, with six levels from 0 - top in dark pink to 5 - Lowest in pale pink. 3 - Medium has a check mark.">

These are the default levels. You can change them in [Settings](#settings).

| Level | Color |
|---|---|
| `0 - top` | `#ad1457` |
| `1 - Highest` | `#d81b60` |
| `2 - High` | `#ec407a` |
| `3 - Medium` | `#f06292` |
| `4 - Low` | `#f48fb1` |
| `5 - Lowest` | `#f8bbd0` |

### In Bases

A Bases table with a `note.priority` column shows the same pills. Picking a level there saves it to that row's note.

<img src="docs/screenshots/bases.png" width="652" alt="A Bases table of six household jobs, sorted by priority from 0 - top to 5 - Lowest, each with its colored pill.">

### Values that aren't a level

A value that isn't one of your labels stays in the note until you pick a level.

<img src="docs/screenshots/unmatched.png" width="362" alt="Two table rows. One pill says urgent and has a red outline. The other says Legacy: true and has a dashed outline.">

- **Dashed outline**, such as `Legacy: true`: an old `true` or `false` checkbox value. [Migrate](#migrate) changes them all at once.
- **Red outline**: anything else, such as `urgent`, `2` or a list. Labels must match exactly, so `2 - high` isn't `2 - High`.
- **Pick priority**: the property is empty.

### Sorting

Levels are stored as text, so Bases and Dataview sort them by label: alphabetically, except that Bases compares numbers by their value. The order in the plugin's settings doesn't affect sorting. It only sets the order of the dropdown, and which level [Migrate](#migrate) suggests for `true`.

With the default labels, an ascending sort puts `0 - top` first. If you write your own labels, start each with a number to keep them in order. Without numbers, `High`, `Low` and `Medium` sort in that order.

When numbers have different lengths, Bases puts `2 - Soon` before `10 - Someday`, and Dataview puts it after. If you use Dataview, give every number as many digits as your highest one: with ten levels, `01`, `02`, up to `10`.

In a Bases table in Obsidian 1.15.1, notes with an empty or missing priority came last in both ascending and descending order. While some notes still have `true` or `false`, the sort can put levels in the wrong order, so [migrate](#migrate) those first.

## Settings

Under **Settings → Priority Property** you can rename, recolor, add, delete and reorder the levels. There's no save button: a new label is saved when you leave its field or press Enter, a color when you finish picking it, and everything else right away. Open pills then update. The levels are for this vault only.

<img src="docs/screenshots/settings.png" width="710" alt="The settings tab. Each of the six levels has a pill, a label field, a color swatch, and buttons to move it up, move it down or delete it. Below are Add level and Reset levels.">

- Renaming or deleting a level doesn't change your notes. A note with the old label keeps it, with a red outline, until you pick a level.
- Labels can't be blank or repeated. While one is, its row shows an error, nothing is saved, and the last valid levels stay in use. Leaving the settings then drops the unsaved changes.
- You can't delete the last level.
- If Obsidian can't write the settings file, a message says your changes will be lost on restart. It goes away once a save works.
- **Reset levels** brings back the six default levels after asking you to confirm.

## Migrate

If you used `priority` as a checkbox, the command **Migrate true/false priority values** turns those values into levels.

**Back up your vault first: the plugin can't undo a migration.**

<img src="docs/screenshots/migrate.png" width="560" alt="The Migrate dialog. True changes to 1 - Highest and false to Remove the property. Below, four notes are listed with their old and new values, above the buttons Migrate 4 notes and Cancel.">

1. Run the command from the command palette. It lists every note whose `priority` is `true` or `false`, with what each value becomes.
2. Under **Change true to** and **Change false to**, choose a level or **Remove the property**. At first, `true` becomes your second level (or your only one) and `false` is removed.
3. Press the button that counts the notes in the list, such as **Migrate 4 notes**. Nothing changes before that. At the end you see how many notes changed, and which ones were skipped or failed. Keep the plugin on until then: turning it off stops the migration partway, with no report.

Only real `true` and `false` values count, not text such as `"true"`. A note whose priority changed after the list opened is skipped. One that was moved or deleted since then is reported as failed, and a different note now in its place is left untouched.

Obsidian rewrites the whole properties block of each note it changes. YAML comments are lost, and quotes and spacing can change. The other properties keep their values, and the text of the note stays as it is. If `priority` was the only property and you remove it, the empty block goes too.

## Limits

- **An Obsidian update can break it.** Obsidian has no official way to change how a property looks, so the plugin relies on Obsidian's internal code. If that code changes, the plugin normally shows a message and leaves you the standard editor. Your notes are plain text either way.
- **Some places don't show the pill:** the raw YAML in Source mode, and formula or file columns in Bases.
- **Migrating can't be undone**, and it rewrites the properties block of each note it changes. See [Migrate](#migrate).
- **It hasn't been tested on mobile.** Obsidian lets you install it there.

The plugin doesn't change the property's type in Obsidian. If you had set it to Checkbox, it stays Checkbox, even after a migration. Disable the plugin and `priority` shows the standard editor again.

## Development

You need Node.js 26, the version CI uses.

```bash
npm ci
npm run build   # writes main.js
npm run dev     # rebuilds main.js when a source file changes
npm run check   # types and lint
npm test
```

### Try it in a scratch vault

`scripts/dev-vault.sh` builds the plugin and opens it in two scratch vaults with sample notes. It needs macOS, `jq` and Obsidian's command line interface (`obsidian`). Each run resets the sample notes and Base, the property types and the list of enabled plugins in both vaults.

The script can only open vaults Obsidian already knows, so the first run stops and prints two folders. In Obsidian, choose **Open another vault**, then **Open folder as vault**, for each folder. Then run the script again.

### Cut a release

1. In a pull request, set the new version in `manifest.json` and `package.json`, and add it to `versions.json` with the oldest Obsidian version it supports. Run `npm install` to update `package-lock.json`.
2. After the merge, tag the latest commit on GitHub's `main` with the exact version, without a leading `v`, and push the tag: `git fetch origin && git tag -m 0.2.0 0.2.0 origin/main && git push origin 0.2.0`.
3. The [release workflow](.github/workflows/release.yml) checks, tests and builds the plugin, then creates a draft release with the three files. If the tag isn't the version in `manifest.json`, it fails and creates nothing.
4. Read the draft on the Releases page and publish it.

## License

[MIT](LICENSE)
