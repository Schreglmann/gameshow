/**
 * Links into the game editor. The admin routes by hash: `#games/<file>[/<instance>]`
 * makes AdminScreen's hashchange listener switch to the Spiele tab and open that
 * game (see AdminScreen.parseHash / syncFromHash). Both parts are URI-encoded so
 * a `#`, `/` or space in a file or instance name can't break the route.
 */
export function gameEditorHash(fileName: string, instance?: string): string {
  const file = encodeURIComponent(fileName);
  return instance ? `games/${file}/${encodeURIComponent(instance)}` : `games/${file}`;
}

/** Open a game (and instance) in the Spiele tab's editor. */
export function openGame(fileName: string, instance?: string): void {
  window.location.hash = gameEditorHash(fileName, instance);
}
