#!/usr/bin/env bash
set -euo pipefail

REPO="HanzelBro/antigravity-pet"
VERSION="latest"
FROM_SOURCE=0
FROM_RELEASE=0

usage() {
  cat <<'EOF'
Usage: install.sh [options]

Options:
  --from-source          Install from local cloned repository
  --from-release         Download and install from GitHub Releases
  --repo <owner/repo>    GitHub repository (default: HanzelBro/antigravity-pet)
  --version <tag|latest> Release tag to install (default: latest)
  -h, --help             Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-source) FROM_SOURCE=1; shift ;;
    --from-release) FROM_RELEASE=1; shift ;;
    --repo)
      [[ $# -ge 2 ]] || { echo "Error: --repo requires a value." >&2; exit 1; }
      REPO="$2"
      shift 2
      ;;
    --version)
      [[ $# -ge 2 ]] || { echo "Error: --version requires a value." >&2; exit 1; }
      VERSION="$2"
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Error: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

if [[ "$FROM_SOURCE" -eq 1 && "$FROM_RELEASE" -eq 1 ]]; then
  echo "Error: cannot combine --from-source and --from-release." >&2
  exit 1
fi

command -v node >/dev/null 2>&1 || {
  echo "Error: Node.js (>= 18) is required but was not found in PATH." >&2
  exit 1
}
NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [[ "$NODE_MAJOR" -lt 18 ]]; then
  echo "Error: Node.js >= 18 is required (found $(node -v))." >&2
  exit 1
fi

SCRIPT_DIR=""
if [[ -n "${BASH_SOURCE[0]:-}" && -f "${BASH_SOURCE[0]}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
fi

LOCAL_REPO_ROOT=""
if [[ -n "$SCRIPT_DIR" && -f "$SCRIPT_DIR/../plugin/plugin.json" ]]; then
  LOCAL_REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
fi

USE_LOCAL_SOURCE=0
if [[ "$FROM_SOURCE" -eq 1 ]]; then
  USE_LOCAL_SOURCE=1
elif [[ "$FROM_RELEASE" -eq 0 && -n "$LOCAL_REPO_ROOT" ]]; then
  USE_LOCAL_SOURCE=1
fi

TARGET_DIR="$HOME/.gemini/config/plugins/antigravity-pet"
PARENT_DIR="$(dirname "$TARGET_DIR")"

STAGE_DIR=""
TEMP_ROOT=""
cleanup() {
  if [[ -n "$STAGE_DIR" && -e "$STAGE_DIR" ]]; then
    rm -rf "$STAGE_DIR"
  fi
  if [[ -n "$TEMP_ROOT" && -e "$TEMP_ROOT" ]]; then
    rm -rf "$TEMP_ROOT"
  fi
}
trap cleanup EXIT

stage_and_swap() {
  local src_root="$1"
  local panel_src="$2"
  local plugin_root="$3"

  mkdir -p "$PARENT_DIR"
  STAGE_DIR="$(mktemp -d "$PARENT_DIR/.antigravity-pet.staging-XXXXXX")"

  mkdir -p \
    "$STAGE_DIR/server" \
    "$STAGE_DIR/shared" \
    "$STAGE_DIR/ui" \
    "$STAGE_DIR/rules" \
    "$STAGE_DIR/assets"

  cp "$plugin_root/plugin.json" "$STAGE_DIR/plugin.json"
  cp "$plugin_root/mcp_config.json" "$STAGE_DIR/mcp_config.json"
  cp "$plugin_root/hooks.json" "$STAGE_DIR/hooks.json"
  cp "$plugin_root/rules/AGENTS.md" "$STAGE_DIR/rules/AGENTS.md"
  cp "$plugin_root/assets/logo.svg" "$STAGE_DIR/assets/logo.svg"

  cp "$src_root/server/mcp-server.mjs" "$STAGE_DIR/server/mcp-server.mjs"
  cp "$src_root/server/state-engine.mjs" "$STAGE_DIR/server/state-engine.mjs"
  cp "$src_root/server/pet-hook.mjs" "$STAGE_DIR/server/pet-hook.mjs"
  cp "$src_root/shared/pet-sprites.json" "$STAGE_DIR/shared/pet-sprites.json"
  cp "$panel_src" "$STAGE_DIR/ui/panel.html"

  if [[ -d "$STAGE_DIR/node_modules" ]]; then
    echo "Error: unexpected node_modules in staging directory." >&2
    exit 1
  fi

  local backup_dir=""
  if [[ -e "$TARGET_DIR" ]]; then
    backup_dir="$(mktemp -u "$PARENT_DIR/.antigravity-pet.backup-XXXXXX")"
    mv "$TARGET_DIR" "$backup_dir"
  fi
  if ! mv "$STAGE_DIR" "$TARGET_DIR"; then
    if [[ -n "$backup_dir" && -e "$backup_dir" ]]; then
      mv "$backup_dir" "$TARGET_DIR" || true
    fi
    exit 1
  fi
  STAGE_DIR=""
  if [[ -n "$backup_dir" && -e "$backup_dir" ]]; then
    rm -rf "$backup_dir"
  fi
}

verify_sha256() {
  local file_path="$1"
  local expected="$2"
  local actual=""
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file_path" | awk '{print tolower($1)}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file_path" | awk '{print tolower($1)}')"
  else
    echo "Warning: neither sha256sum nor shasum found; skipping SHA-256 verification." >&2
    return 0
  fi

  if [[ "$actual" != "$expected" ]]; then
    echo "Error: SHA-256 mismatch for $(basename "$file_path")! Expected $expected, got $actual." >&2
    exit 1
  fi
  echo "Verified SHA-256 checksum: $actual"
}

if [[ "$USE_LOCAL_SOURCE" -eq 1 ]]; then
  if [[ -z "$LOCAL_REPO_ROOT" ]]; then
    echo "Error: local repository root not found. Clone the repo first or pass --from-release." >&2
    exit 1
  fi

  echo "Installing Antigravity Pet from local source ($LOCAL_REPO_ROOT)..."
  if [[ ! -d "$LOCAL_REPO_ROOT/node_modules" ]]; then
    echo "Installing build devDependencies..."
    (cd "$LOCAL_REPO_ROOT" && npm ci)
  fi
  if [[ ! -f "$LOCAL_REPO_ROOT/dist/panel.html" ]]; then
    echo "Building UI bundle..."
    (cd "$LOCAL_REPO_ROOT" && npm run build:ui)
  fi
  for req in \
    "$LOCAL_REPO_ROOT/plugin/plugin.json" \
    "$LOCAL_REPO_ROOT/server/mcp-server.mjs" \
    "$LOCAL_REPO_ROOT/server/state-engine.mjs" \
    "$LOCAL_REPO_ROOT/server/pet-hook.mjs" \
    "$LOCAL_REPO_ROOT/shared/pet-sprites.json" \
    "$LOCAL_REPO_ROOT/dist/panel.html"; do
    [[ -f "$req" ]] || { echo "Error: required file missing: $req" >&2; exit 1; }
  done

  stage_and_swap "$LOCAL_REPO_ROOT" "$LOCAL_REPO_ROOT/dist/panel.html" "$LOCAL_REPO_ROOT/plugin"
  echo "Installed Antigravity Pet (source) to $TARGET_DIR"
else
  command -v curl >/dev/null 2>&1 || { echo "Error: curl is required for --from-release." >&2; exit 1; }
  command -v unzip >/dev/null 2>&1 || { echo "Error: unzip is required for --from-release." >&2; exit 1; }

  if [[ "$VERSION" == "latest" ]]; then
    API_URL="https://api.github.com/repos/$REPO/releases/latest"
  else
    API_URL="https://api.github.com/repos/$REPO/releases/tags/$VERSION"
  fi

  TEMP_ROOT="$(mktemp -d)"

  echo "Fetching release metadata from $API_URL..."
  RELEASE_JSON="$TEMP_ROOT/release.json"
  curl -fsSL -H "User-Agent: antigravity-pet-installer" "$API_URL" -o "$RELEASE_JSON"

  META="$(node -e '
    const fs = require("fs");
    const rel = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    const assets = Array.isArray(rel.assets) ? rel.assets : [];
    const zip = assets.find((a) => /antigravity-pet.*\.zip$/i.test(a.name))
      || assets.find((a) => /\.zip$/i.test(a.name));
    if (!zip) process.exit(2);
    const shaExact = assets.find((a) => a.name === zip.name + ".sha256");
    const shaAll = assets.filter((a) => /\.sha256$/i.test(a.name));
    const sha = shaExact || (shaAll.length === 1 ? shaAll[0] : null);
    console.log(rel.tag_name || "");
    console.log(zip.name);
    console.log(zip.browser_download_url);
    console.log(sha ? sha.name : "");
    console.log(sha ? sha.browser_download_url : "");
  ' "$RELEASE_JSON")" || {
    echo "Error: no release ZIP asset found for $REPO ($VERSION)." >&2
    exit 1
  }

  TAG_NAME="$(printf '%s\n' "$META" | sed -n '1p')"
  ZIP_NAME="$(printf '%s\n' "$META" | sed -n '2p')"
  ZIP_URL="$(printf '%s\n' "$META" | sed -n '3p')"
  SHA_NAME="$(printf '%s\n' "$META" | sed -n '4p')"
  SHA_URL="$(printf '%s\n' "$META" | sed -n '5p')"

  ZIP_FILE="$TEMP_ROOT/$ZIP_NAME"
  EXTRACT_DIR="$TEMP_ROOT/extracted"
  mkdir -p "$EXTRACT_DIR"

  echo "Downloading $ZIP_NAME ($TAG_NAME)..."
  curl -fsSL -H "User-Agent: antigravity-pet-installer" "$ZIP_URL" -o "$ZIP_FILE"

  if [[ -n "$SHA_URL" ]]; then
    SHA_FILE="$TEMP_ROOT/$SHA_NAME"
    curl -fsSL -H "User-Agent: antigravity-pet-installer" "$SHA_URL" -o "$SHA_FILE"
    EXPECTED_HASH="$(tr -d '\r' < "$SHA_FILE" | awk 'NR==1 { print tolower($1) }')"
    if [[ ! "$EXPECTED_HASH" =~ ^[0-9a-f]{64}$ ]]; then
      echo "Error: could not parse SHA-256 checksum from $SHA_NAME." >&2
      exit 1
    fi
    verify_sha256 "$ZIP_FILE" "$EXPECTED_HASH"
  else
    echo "Warning: no SHA-256 asset found for $ZIP_NAME; skipping checksum verification." >&2
  fi

  echo "Extracting plugin bundle..."
  unzip -q "$ZIP_FILE" -d "$EXTRACT_DIR"

  SRC_ROOT="$EXTRACT_DIR"
  if [[ ! -f "$SRC_ROOT/plugin.json" ]]; then
    NESTED="$(find "$EXTRACT_DIR" -mindepth 1 -maxdepth 1 -type d | head -n 1 || true)"
    if [[ -n "$NESTED" && -f "$NESTED/plugin.json" ]]; then
      SRC_ROOT="$NESTED"
    fi
  fi

  for req in \
    "$SRC_ROOT/plugin.json" \
    "$SRC_ROOT/server/mcp-server.mjs" \
    "$SRC_ROOT/server/state-engine.mjs" \
    "$SRC_ROOT/server/pet-hook.mjs" \
    "$SRC_ROOT/shared/pet-sprites.json" \
    "$SRC_ROOT/ui/panel.html"; do
    [[ -f "$req" ]] || { echo "Error: archive missing required file: $req" >&2; exit 1; }
  done

  stage_and_swap "$SRC_ROOT" "$SRC_ROOT/ui/panel.html" "$SRC_ROOT"
  echo "Installed Antigravity Pet $TAG_NAME to $TARGET_DIR (Windows .exe overlay skipped)"
fi

cat <<'EOF'

Note: On macOS/Linux the desktop Win32 overlay is disabled; the MCP App panel and 0-token task tracking work in Antigravity Desktop.

Next steps:
  1. Restart Antigravity Desktop (or reload MCP servers in Settings -> Plugins).
  2. Open 'Antigravity Pet' from the sidebar or ask the agent: 'Open the Antigravity Pet panel'.
EOF
