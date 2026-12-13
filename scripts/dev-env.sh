# From the repository root: source scripts/dev-env.sh
if [ ! -f src-tauri/tauri.conf.json ]; then
  echo '请在 Diary 根目录加载开发环境' >&2
  return 1
fi
export CARGO_HOME="$PWD/.cache/cargo"
export RUSTUP_HOME="$PWD/.cache/rustup"
export CARGO_TARGET_DIR="$PWD/.cache/build/cargo-target"
export TMPDIR="$PWD/.cache/tmp"
export XDG_CACHE_HOME="$PWD/.cache/home-cache"
export CLANG_MODULE_CACHE_PATH="$TMPDIR/clang"
export npm_config_cache="$PWD/.cache/npm"
unset NODE_COMPILE_CACHE
export PATH="$CARGO_HOME/bin:$PATH"
mkdir -p "$TMPDIR" "$XDG_CACHE_HOME" .cache/logs
