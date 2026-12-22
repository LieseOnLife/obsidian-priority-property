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

# Writes stdin to a seed file. Unlinks first, so a symlink planted at that path is replaced
# rather than followed.
put() { rm -f "$1" && cat > "$1"; }

seed_vault() {
  local dir="$1" types="$2"
  local plugin_dir="$dir/.obsidian/plugins/$plugin_id"
  # Every directory from ~/.local down to the plugin folder must be a real directory (checked
  # parent first, before creating it), so no write lands outside $state.
  local d
  for d in "$HOME/.local" "$HOME/.local/state" "$state" "$dir" "$dir/notes" "$dir/.obsidian" "$dir/.obsidian/plugins" "$plugin_dir"; do
    [[ -L "$d" || -e "$d" ]] || mkdir "$d"
    if [[ -L "$d" || ! -d "$d" ]]; then
      echo "dev-vault: $d is not a plain directory; refusing to seed" >&2
      exit 1
    fi
  done
  for file in main.js manifest.json styles.css; do
    ln -sfn "$repo/$file" "$plugin_dir/$file"
  done
  printf '["%s"]\n' "$plugin_id" | put "$dir/.obsidian/community-plugins.json"
  printf '{"types":%s}\n' "$types" | put "$dir/.obsidian/types.json"

  local labels=("0 - top" "1 - Highest" "2 - High" "3 - Medium" "4 - Low" "5 - Lowest")
  for label in "${labels[@]}"; do
    printf -- '---\npriority: %s\nstatus: open\n---\nSeeded with a default level.\n' "$label" \
      | put "$dir/notes/Level ${label%% *}.md"
  done
  note() { printf -- '---\n%s\nstatus: open\n---\n%s\n' "$2" "$3" | put "$dir/notes/$1.md"; }
  note "Legacy true" "priority: true" "Old checkbox value."
  note "Legacy false" "priority: false" "Old checkbox value."
  note "Unknown number" "priority: 2" "A YAML number, not a label."
  note "Unknown list" $'priority:\n  - 2 - High\n  - 3 - Medium' "A list."
  note "Unknown case" "priority: 2 - high" "Lowercase h: no exact match."
  note "Empty" "priority:" "Empty value."
  printf -- '---\nstatus: open\n---\nNo priority property.\n' | put "$dir/notes/No priority.md"

  put "$dir/Priorities.base" <<'EOF'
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
  # The CLI picks a vault by folder name, so a second registered vault with this name could be
  # the one it talks to.
  count="$(jq --arg n "$name" '[.vaults[] | select(.path | split("/") | last == $n)] | length' "$config" 2>/dev/null || echo 0)"
  if ((count > 1)); then
    echo "dev-vault: Obsidian has $count vaults named $name; the CLI can't tell them apart. Rename the other one." >&2
    exit 1
  fi
done
if ((${#missing[@]})); then
  echo "dev-vault: Obsidian doesn't know these scratch vaults yet. In Obsidian, use" >&2
  echo "'Open another vault' > 'Open folder as vault' on each, then re-run:" >&2
  printf '  %s\n' "${missing[@]}" >&2
  exit 1
fi

# The vault path as a JavaScript string literal, so a quote in $HOME can't break the eval.
js_path() { jq -n --arg p "$state/$1" '$p'; }

for name in test-vault test-vault-2; do
  open "obsidian://open?path=$state/$name"
  for _ in $(seq 60); do
    obsidian vault="$name" eval code="app.vault.adapter.basePath === $(js_path "$name") || null" 2>/dev/null | grep -q true && break
    sleep 1
  done
done

for vault in test-vault test-vault-2; do
  result="$(obsidian vault="$vault" eval code="(async () => {
    // Belt and braces for the name check above: act only inside the scratch vault.
    if (app.vault.adapter.basePath !== $(js_path "$vault")) throw new Error('not the scratch vault: ' + app.vault.adapter.basePath);
    await app.plugins.setEnable(true);
    // Reload so an already-open vault runs the bundle just built.
    if (app.plugins.enabledPlugins.has('$plugin_id')) await app.plugins.disablePlugin('$plugin_id');
    await app.plugins.enablePluginAndSave('$plugin_id');
    return app.plugins.enabledPlugins.has('$plugin_id');
  })()" 2>&1)"
  echo "$vault: $result"
  [[ "$result" == *"=> true"* ]] || exit 1
done
