#!/usr/bin/env bash
# Builds the plugin, (re)creates the two scratch vaults with seed notes, links the build into
# each, opens them in Obsidian and enables the plugin. Re-running resets the seed notes.
#   test-vault:   priority type inferred (checkbox, from the true/false notes)
#   test-vault-2: priority explicitly assigned checkbox in .obsidian/types.json
# Obsidian names a vault after its folder, so the CLI calls them vault=test-vault / test-vault-2.
# Never point this at a real vault.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
state="$HOME/.local/state/priority-property"
plugin_id="priority-property"

(cd "$repo" && npm run build --silent)

seed_vault() {
  local dir="$1" types="$2"
  local plugin_dir="$dir/.obsidian/plugins/$plugin_id"
  mkdir -p "$dir/notes" "$plugin_dir"
  for file in main.js manifest.json styles.css; do
    ln -sfn "$repo/$file" "$plugin_dir/$file"
  done
  printf '["%s"]\n' "$plugin_id" > "$dir/.obsidian/community-plugins.json"
  printf '{"types":%s}\n' "$types" > "$dir/.obsidian/types.json"

  rm -f "$dir"/notes/*.md
  local labels=("0 - top" "1 - Highest" "2 - High" "3 - Medium" "4 - Low" "5 - Lowest")
  for label in "${labels[@]}"; do
    printf -- '---\npriority: %s\nstatus: open\n---\nSeeded with a default level.\n' "$label" \
      > "$dir/notes/Level ${label%% *}.md"
  done
  note() { printf -- '---\n%s\nstatus: open\n---\n%s\n' "$2" "$3" > "$dir/notes/$1.md"; }
  note "Legacy true" "priority: true" "Old checkbox value."
  note "Legacy false" "priority: false" "Old checkbox value."
  note "Unknown number" "priority: 2" "A YAML number, not a label."
  note "Unknown list" $'priority:\n  - 2 - High\n  - 3 - Medium' "A list."
  note "Unknown case" "priority: 2 - high" "Lowercase h: no exact match."
  note "Empty" "priority:" "Empty value."
  printf -- '---\nstatus: open\n---\nNo priority property.\n' > "$dir/notes/No priority.md"

  cat > "$dir/Priorities.base" <<'EOF'
views:
  - type: table
    name: All notes
    filters:
      and:
        - file.inFolder("notes")
    order:
      - file.name
      - note.priority
      - note.status
    sort:
      - property: file.name
        direction: ASC
EOF
}

seed_vault "$state/test-vault" '{"status":"text"}'
seed_vault "$state/test-vault-2" '{"priority":"checkbox","status":"text"}'

# obsidian://open only opens vaults Obsidian already knows. The script never registers one
# itself (that means editing Obsidian's global config) and never quits Obsidian (that would
# close the real vault windows too), so a new scratch vault is opened once by hand.
config="$HOME/Library/Application Support/obsidian/obsidian.json"
missing=()
for name in test-vault test-vault-2; do
  jq -e --arg p "$state/$name" '.vaults | any(.path == $p)' "$config" > /dev/null 2>&1 || missing+=("$state/$name")
done
if ((${#missing[@]})); then
  echo "dev-vault: Obsidian doesn't know these scratch vaults yet. In Obsidian, use" >&2
  echo "'Open another vault' > 'Open folder as vault' on each, then re-run:" >&2
  printf '  %s\n' "${missing[@]}" >&2
  exit 1
fi

for name in test-vault test-vault-2; do
  open "obsidian://open?path=$state/$name"
  for _ in $(seq 60); do
    obsidian vault="$name" eval code='1' > /dev/null 2>&1 && break
    sleep 1
  done
done

for vault in test-vault test-vault-2; do
  obsidian vault="$vault" eval code="(async () => {
    await app.plugins.setEnable(true);
    // Reload so an already-open vault runs the bundle just built.
    if (app.plugins.enabledPlugins.has('$plugin_id')) await app.plugins.disablePlugin('$plugin_id');
    await app.plugins.enablePluginAndSave('$plugin_id');
    return app.plugins.enabledPlugins.has('$plugin_id');
  })()"
done
