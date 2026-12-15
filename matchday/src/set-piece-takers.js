// A duty belongs to the player, independent of slot changes. A player may
// take more than one kind. The normal selection remains available throughout.
export const takerKinds = Object.freeze({
  corner: 'Corners', 'free-kick': 'Attacking free kicks', penalty: 'Penalties'
});

export function takerProblem(choices, players, live = false) {
  if (choices === undefined) return null;
  if (!choices || Object.getPrototypeOf(choices) !== Object.prototype)
    return 'Choose set-piece takers from the list.';
  for (const [kind, id] of Object.entries(choices)) {
    if (!Object.hasOwn(takerKinds, kind)) return 'Choose a listed set piece.';
    if (live && id === null) continue; // explicitly return to automatic selection
    if (typeof id !== 'string' || !players.some(p => p.id === id && p.position !== 'GK'))
      return 'Choose a set-piece taker from the outfield players on the pitch.';
  }
  return null;
}

// Canonical order makes a retry independent of how the controls were edited.
// After a substitution, injury or dismissal omit any unavailable taker.
export function takers(choices, players) {
  const result = {};
  for (const kind of Object.keys(takerKinds)) {
    const id = choices?.[kind];
    if (id && players.some(p => p.id === id && p.position !== 'GK')) result[kind] = id;
  }
  return result;
}
