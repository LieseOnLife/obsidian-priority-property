#!/usr/bin/env bash
# Builds the plugin, (re)creates the two scratch vaults with seed notes, links the build into
# each, opens them in Obsidian and enables the plugin. Re-running resets the seed notes.
#   test-vault:   priority type inferred (checkbox, from the true/false notes)
#   test-vault-2: priority explicitly assigned checkbox in .obsidian/types.json
# Obsidian names a vault after its folder, so the CLI calls them vault=test-vault / test-vault-2.
# Never point this at a real vault.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
state="${PRIORITY_PROPERTY_STATE:-$HOME/.local/state/priority-property}"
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

# obsidian://open only opens registered vaults, and Obsidian rewrites obsidian.json while it
# runs, so a new vault can only be registered while Obsidian is closed. Never quit it here:
# that would close the real vault windows too.
config="$HOME/Library/Application Support/obsidian/obsidian.json"
missing=()
for name in test-vault test-vault-2; do
  jq -e --arg p "$state/$name" '.vaults | any(.path == $p)' "$config" > /dev/null || missing+=("$state/$name")
done
if ((${#missing[@]})); then
  if pgrep -x Obsidian > /dev/null; then
    echo "dev-vault: scratch vaults aren't registered yet. Quit Obsidian once, then re-run." >&2
    exit 1
  fi
  for path in "${missing[@]}"; do
    jq --arg id "$(openssl rand -hex 8)" --arg p "$path" --argjson ts "$(date +%s000)" \
      '.vaults[$id] = {path: $p, ts: $ts}' "$config" > "$config.tmp" && mv "$config.tmp" "$config"
  done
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
    await app.plugins.enablePluginAndSave('$plugin_id');
    return app.plugins.enabledPlugins.has('$plugin_id');
  })()"
done
